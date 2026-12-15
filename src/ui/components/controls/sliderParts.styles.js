// Keep both slider types and the histograms beneath their tracks aligned.
export const sliderThumbSize = 'clamp(16px, calc(var(--helios-ui-target-min) * 0.62), 22px)';
export const intervalThumbSize = `var(--helios-ui-range2-thumb, ${sliderThumbSize})`;

export const sliderTrack = `
    position: absolute;
    inset-block-start: calc(50% - var(--helios-ui-slider-track-h, 6px) / 2);
    block-size: var(--helios-ui-slider-track-h, 6px);
    border-radius: var(--helios-ui-radius-pill);
    background: var(--helios-ui-slider-track, var(--helios-ui-track));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--helios-ui-fg) 12%, transparent);
    pointer-events: none;
`;

export const sliderThumb = `
    box-sizing: border-box;
    position: absolute;
    inset-block-start: calc(50% - var(--h-thumb) / 2);
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    border: 1px solid color-mix(in srgb, var(--helios-ui-fill) 70%, var(--helios-ui-control-border));
    border-radius: 50%;
    background: var(--helios-ui-slider-thumb, color-mix(in srgb, var(--helios-ui-fill) 14%, var(--helios-ui-bg-solid)));
`;
