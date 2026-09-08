# Multiline label repair — 2026-09-08

The actual Max Chars control reproduced the reported failure in both 2D and
3D on a 10,000-node Watts–Strogatz network before editing. The setting changed,
but `node-1234` remained a single line even with a two-character limit.

The old wrapper only broke at whitespace. Long individual words were counted
as fully consumed without splitting them, and explicit newlines were flattened.
The shared regular/hover wrapper now splits long identifiers, prefers word
boundaries, preserves explicit line breaks, and truncates the final row with
an ellipsis within its character budget. Grapheme segmentation keeps emoji and
combining sequences intact. Short labels that fit avoid segmentation.

For example, `maxChars: 2, maxRows: 2` renders `node-1234` as `no` / `d…`.
`maxChars: 0` disables automatic wrapping but still honors explicit newlines
and `maxRows`. Increasing either limit uses the original source text, including
when an existing label is remeasured before a new canonical evaluation. No
membership timing, Scheduler authorization, or network-wide traversal changed.

## Verification

- Before-fix unit and actual-control browser reproductions fail as expected.
- All 918 unit tests pass; the library build and `git diff --check` pass.
- Actual UI checks pass in 2D and 3D on both native WebGPU and WebGL2. They
  change Max Chars to 2, change Max Rows to 1, restore the original text, and
  exercise explicit newlines with automatic wrapping disabled.
- WebGPU passes both extended hover/style cases as well. These change wrapping
  while the pointer remains over a node, restore text, and exercise inherited,
  customized and removed hover/selected/highlighted styles.
- Saved two-character-row screenshots were inspected. Tests assert nonempty
  label populations and exact SVG tspan contents, not just setting values.

### Headed WebGL hover audit

Several runs with a screenshot taken between establishing hover and changing
Max Chars failed the assertion for the original node. Diagnostics showed a
different hovered node, with its two-row label correctly rendered (`no` / `d…`).
The pointer ended at the identical fractional coordinate across three failures.
Removing that mid-interaction screenshot produced three consecutive complete
2D hover/style passes. A separate screenshot pointer probe also passed, with
unchanged coordinates immediately before and after capture, so screenshot
causality is not established. The test keeps its original-node assertions and
captures pointer/hover diagnostics on failure; it no longer takes a screenshot
midway through that assertion sequence. This is not evidence that every prior
intermittent WebGL hover issue is fixed.

The final combined WebGL run (`webgl-verified.log`) passed both actual UI cases
and the complete 2D hover/style case. The 3D case wrapped the hovered label
successfully but lost the original node's overlay during restoration to 45
characters, failing that assertion. Thus the final combined WebGL run is 3/4,
not an all-pass result. An earlier complete 3D hover/style run did pass, but
that does not resolve the intermittent failure. Hover stability remains open;
the multiline control reproduction itself passes in both dimensions/backends.

Logs, screenshots, before-source copies and the isolated wrapping/remeasurement
patch are under `artifacts/labels-multiline-2026-09-08/`.

Commands from `helios-web`:

```sh
npm test
npm run build
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- tests/labels-multiline.spec.js tests/hover-label-forced-overlay.spec.js --grep 'multiline labels respond|independent label styles' --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&nodes=10000&renderer=webgl' HELIOS_WEBGPU_ALL=1 npm run test:e2e:webgpu -- tests/labels-multiline.spec.js tests/hover-label-forced-overlay.spec.js --grep 'multiline labels respond|independent label styles' --workers=1
```
