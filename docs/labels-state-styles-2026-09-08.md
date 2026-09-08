# Independent label state styles — 2026-09-08

The library now supports `hoverStyle`, `selectedStyle` and `highlightedStyle`
through `helios.labels(...)` and the constructor's `labels` option. Each inherits
from the original label style. Hovered and selected labels default to bold and
2 typographic points larger; highlighted labels default to bold at the original
size. Exactly one override applies: hover, otherwise selected, otherwise
highlighted. They do not stack.

Style objects patch existing overrides. A null property removes that override;
a whole-style null returns all attributes to the original label. Base style
changes continue to affect inherited attributes. Styles serialize and restore,
including removed attributes, without resurrecting defaults.

Supported attributes: `fontSizeDeltaPt`, absolute `fontSizePx`, `fontSizeScale`,
`fontWeight`, `fontFamily`, `fill`, `outlineColor`, and `outlineWidth`. An absolute
font size overrides the additive delta. One typographic point is 96/72 CSS px.

```js
helios.labels({
  hoverStyle: { fontSizeDeltaPt: 2, fontWeight: 'bold' },
  selectedStyle: { fontSizeDeltaPt: 2, fontWeight: 'bold', fill: '#ffcc33' },
  highlightedStyle: { fontWeight: 'bold', fill: '#88ccff' },
});
helios.labels({ hoverStyle: null });
helios.labels({ selectedStyle: { fontSizeDeltaPt: null } });
```

## Rendering and performance

Candidate measurement resolves each state's font before collision placement.
Font weight is part of the text-metric cache key. Larger outlines expand the
measured bounds. Resident measurements refresh when their style/config or state
tier changes, and the forced hover rectangle uses its own measured style.

Styles are resolved once per state within each measurement batch. SVG state
paint is inherited where possible, and cached so unchanged tracking frames do
not rewrite it. Returning to the original style removes obsolete text-level
attributes. No new network-wide read or GPU resource is introduced. Existing
priority and elapsed Scheduler membership rules remain intact.

## Validation

- All 916 unit tests and the library build pass, as does `git diff --check`.
- Native WebGPU and WebGL each pass 11 distinct browser checks: 2D/3D style
  defaults/customization/removal, forced-hover isolation, 2D/3D resize/camera
  margin behavior, opposite-side entry across large nodes, Selected Only, and
  selected/highlighted priority competition.
- The final SVG cache optimization is additionally checked by rerunning both
  style cases and forced-hover isolation on WebGPU.
- Style browser tests use real 10,000-node Watts–Strogatz networks and read
  computed SVG size, weight, family and colors. They change style while hovered,
  clear overrides, change the original font size, and exercise selected and
  highlighted states together. Screenshots were saved and inspected.
- Unit tests cover non-stacking inheritance, individual removal, full removal,
  serialization, state-entry restoration, absolute sizes, distinct bold font
  metrics, and unchanged paint writes during tracking.

Logs, screenshots, before-source copies and an isolated production patch are
under `artifacts/labels-state-styles-2026-09-08/`. The initial browser probe used
a helper that preferred nodes absent from the regular-label set; its new
`preferIncluded` option corrects that test setup without weakening assertions.

Commands from helios-web:

```sh
npm test
npm run build
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- tests/hover-label-forced-overlay.spec.js tests/labels-state-priority.spec.js tests/labels-selected-only.spec.js --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&nodes=10000&renderer=webgl' HELIOS_WEBGPU_ALL=1 npm run test:e2e:webgpu -- tests/hover-label-forced-overlay.spec.js tests/labels-state-priority.spec.js tests/labels-selected-only.spec.js --workers=1
```

Source JSDoc documents these options. The package still has no declaration
generation script; generated `src/index.d.ts` was not hand-edited. That existing
tooling gap is also documented in `docs/README.md`.
