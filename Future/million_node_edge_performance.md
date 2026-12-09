# Million-node edge rendering and camera-fit performance

December 8, 2026. On an Apple M1 Max, the comparison between Helios Web dev revisions `ba11059` and `8187ff1` showed **no consistent frame-rate regression**. The earlier 18 versus 11 FPS result came from separate five-second windows with a moving layout and automatic camera. Those runs did not record the camera pose, so the cause of that individual difference is unknown.

## Previous and current dev

The app used Chrome WebGPU, a seeded Watts–Strogatz graph with 1 million nodes and 2 million edges, a running 3D GPU force layout, and a 1280 × 900 viewport. FPS below counts frames submitted by the app over a measurement window that includes the final GPU queue drain. The fixed-camera runs used the same pose on both revisions.

| Camera | Previous dev (`ba11059`) | Current dev (`8187ff1`) | Runs per revision |
| --- | ---: | ---: | ---: |
| Automatic fit | 21.0–21.2 FPS | 22.6–23.5 FPS | 2 |
| Fixed at distance 6,700 | 32.1 FPS | 31.3 FPS | 1 |
| Fixed at distance 3,000 | 3.75–3.88 FPS | 3.69–3.83 FPS | 2 |

The close-up ranges overlap. The wider fixed view has only one pair of measurements, so a small difference remains unresolved. With automatic fitting enabled, sampling bounds at the configured interval reduced average CPU time in the layout step from about 9.0 ms to 0.17 ms. The camera paths differed between revisions during those runs.

## What makes a close-up expensive

On `8187ff1`, freezing the positions and rendering at 2560 × 1800 isolated the cost of drawing edges. Moving the camera from distance 6,700 to 2,600 raised median time per completed draw from **91.4 to 298.7 ms**. With edges hidden, the same two views took **10.0 and 9.1 ms**. This points to the screen area covered by overlapping edges as the main cost in this scene.

A separate test held the close-up pose fixed and timed each draw through GPU completion. Reducing the internal render size had a larger effect than changing the transparency mode.

| Edge rendering | Internal render size | Median completed draw |
| --- | --- | ---: |
| Full-width edges, weighted transparency | 2560 × 1800 | 298.2 ms |
| Full-width edges, alpha blending | 2560 × 1800 | 290.4 ms |
| Fast lines | 2560 × 1800 | 156.8 ms |
| Full-width edges, weighted transparency | 1280 × 900 | 106.8 ms |
| Fast lines | 1280 × 900 | 61.5 ms |

For straight edges, the existing opt-in `helios.edgeAdaptiveQuality({ enabled: true })` switched to fast lines during a slow running layout and restored full-width edges after it stopped. For views that need mapped widths or decorations, `helios.supersampling('off')` preserves edge geometry. In this test it halved each render dimension. The actual render size depends on the browser’s device pixel ratio.

## What to revisit

1. Extend the [million-node profiler](../scripts/profile-1m-webgpu.mjs) to record the camera pose, layout progress, internal render size, and effective edge mode for each measurement window. Repeat fixed-pose runs in alternating revision order before acting on a small FPS difference.
2. Prototype an opt-in reduction in render resolution during interaction. Measure the time to switch resolutions and restore detail, especially while zooming. Check dashes, arrowheads, mapped widths, and picking alignment on both sides of the switch.
3. Run the same frozen-scene test on Chrome, Safari, and Firefox with WebGPU and WebGL2. Include a plain graph with the feature disabled so any cost to the ordinary path shows up in the comparison.
