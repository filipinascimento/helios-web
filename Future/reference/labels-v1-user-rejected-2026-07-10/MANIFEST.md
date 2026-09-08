# Labels v1 snapshot manifest

## Capture metadata

- Capture date: 2026-07-10
- Source: exact bytes from the current `helios-web` worktree, including modified and untracked files
- Destination: `Future/reference/labels-v1-user-rejected-2026-07-10/`
- Payload files: 27
- Payload bytes: 2,277,272
- Digest algorithm: SHA-256
- Path policy: snapshot paths mirror original repository-relative paths
- Metadata files: `README.md` and this manifest are not included in the payload count or digest table
- Redesign plan with Phase 0 completion recorded: `Future/google_maps_label_system_redesign_plan.md`, 74,690 bytes, SHA-256 `ba66ff11de557c0f707a9acc99c4570c0a61de0f97610d75a73aa2d706210032`

Worktree state values below describe the original at capture time: `modified`, `untracked`, or `clean`. They are informational; the digest is authoritative.

## Ownership and integration categories

- **Core runtime:** rejected selection, projection, placement, lifecycle, rendering, and temporal-stability implementation.
- **Behavior owner:** public configuration, serializable state, hover policy, and behavior-facing API.
- **Helios host:** construction, render-loop invocation, invalidation, camera/network/layout integration, export, facade accessors, and destruction.
- **Interaction integration:** hover/selection behaviors and their shared label policy bridge.
- **Delegate integration:** GPU-position sparse-readback completion callback into the rejected controller.
- **Public surface:** behavior registration, exports, generated declarations, and configuration types.
- **UI integration:** current label controls, state keys, legacy stability knobs, and hover-source controls.
- **Focused unit test:** direct tests of label behavior, position sourcing, selection, placement, transition, pooling, progressive ranking, and stability.
- **Cross-system unit test:** assertions for Helios accessors, lifecycle, camera, filtering, interpolation, layout, hover, and selection coupling.
- **Browser regression:** visible overlay behavior, interaction churn, controls, and SVG figure export.

## Payload inventory

| Original path | Bytes | SHA-256 | Worktree state | Category | Current ownership or integration role |
| --- | ---: | --- | --- | --- | --- |
| `src/Helios.js` | 628426 | `f9b3933db9fe3dfbd2a7a89108c7f44631f21c864dd176dc887d758df9da1569` | modified | Helios host | Constructs and destroys `SvgLabelController`; invokes updates after rendering; forwards camera changes; triggers event-specific full reselections; owns facade accessors and SVG snapshot integration. |
| `src/behaviors/HoverBehavior.js` | 12022 | `bf82f3483a84768580f3ce4c3a021af3537777663eccf943c2b9836afa5ff500` | clean | Interaction integration | Owns hover interaction state and coordinates transient hover-label policy with `LabelsBehavior`. |
| `src/behaviors/LabelsBehavior.js` | 29884 | `f30fe0b5ab7b5535d922603c3b686964e7b2aee3ca13f2c4ffb5a5381803b629` | modified | Behavior owner | Owns public label state, persistence entries, UI metadata, legacy stability knobs, hover policy, and delegation into Helios controller methods. |
| `src/behaviors/SelectionBehavior.js` | 33015 | `87160296c69554a519e7c4782375abcdae931439d60271c9ebb565d01e6b7701` | clean | Interaction integration | Maps selection-display policy to ranked or selected-only label configuration. |
| `src/behaviors/index.js` | 2387 | `793c0531fe985672f1a9552a06919e0f40db880b2b04b90da74fb63ab0401683` | clean | Public surface | Registers and exports the built-in labels behavior. |
| `src/behaviors/interactionShared.js` | 7832 | `f004b799ef79032355cf10a233bf22107fe629905c42f3c86dc909994cacba64` | clean | Interaction integration | Bridges hover state into `LabelsBehavior.setHoverPolicy`. |
| `src/delegates/GpuForcePositionDelegate.js` | 280140 | `2f1371e734f13ed8bd781e1ae8ea157b00475d49cb84a324077ff98639f52af6` | modified | Delegate integration | Completes GPU position readbacks and directly requests rejected-controller reselection through `context.helios._labels`. |
| `src/index.d.ts` | 51112 | `5e5a073537b9fc76824485b30cd2cd85516f4106eab6d4872aa819b2a3c7cb92` | clean | Public surface | Generated declaration snapshot for labels behavior options, state, Helios accessors, and behavior registry types. |
| `src/index.js` | 3869 | `b9b5d4a406328a4a3d81cf0376027fee3cd34faedeeb3908aa972e7a3eca3b58` | clean | Public surface | Re-exports `LabelsBehavior` from the package source surface. |
| `src/labels/LabelStabilityEngine.js` | 32568 | `c99c73b7d3d1664b3d88808ec82f018e9fe97a07f434ed882e6d468906d8cb59` | untracked | Core runtime | Owns rejected temporal records, retained membership, admission budgets, fades/cooldowns, blockers, evidence, and debug state. |
| `src/labels/SvgLabelController.js` | 131731 | `3b6c127b884fad8f6cc8e30b7094a975fd3df3f0625c27bbdf39bbacfa8dfe2f` | modified | Core runtime | Monolithic rejected controller combining configuration, source resolution, candidate ranking, projection, collision placement, temporal reconciliation, SVG DOM, hover overlay, readbacks, progressive scans, scheduling decisions, and snapshots. |
| `src/ui/HeliosUI.js` | 407121 | `539f3d9aec5bf0124a9283e537ae53a13dbeff3743a700de4783ca0fd9858cb6` | modified | UI integration | Maps label behavior state into legacy and current controls, including mode, source, appearance, placement, and stability settings. |
| `src/ui/panels/SelectionPanel.js` | 66136 | `d109ae1461946cfdfce87ca11df493aa7588d57022de3642058bc0f7ef0e2ecd` | modified | UI integration | Provides interaction controls including hover-label source configuration. |
| `src/ui/panels/panelSchema.js` | 19573 | `e65079ebf8d0fb5c81bf80c4c81497571c3728d7c30f4c6474b5fb496b79bf63` | modified | UI integration | Enumerates label state keys and exposes the rejected stability configuration in panel schemas. |
| `tests/accessors.test.js` | 45592 | `94369b266dfe8304652bc74ae78ed7a009e8c810459deb1e5baedcc8ff611e64` | modified | Cross-system unit test | Covers label facade accessors and controller reselection coupling. |
| `tests/behaviors.test.js` | 38776 | `75e9478c1e8dfc780a5782de0576b9fb04097708d68c7e26093e9a6afd3ac5f0` | clean | Cross-system unit test | Covers behavior registration/lifecycle and label behavior configuration delegation. |
| `tests/camera-controls.test.js` | 75998 | `8a660223f72f33569d47ee6bec6d35380fdab4a86a9ab4ce6fb4e2a8938b871c` | clean | Cross-system unit test | Preserves camera-control expectations around label reselection integration. |
| `tests/controls-appearance.spec.js` | 58358 | `48699851f019418bd75e5e675d54ada74f78e4bb99b431bd2b1457d4dd3588d7` | clean | Browser regression | Exercises label mode, capacity, placement, and appearance controls through the live UI. |
| `tests/figure-export.spec.js` | 48641 | `ee5104c152a051492411c6fa354d69c6e3ce2eb40dfa8a5d62ed8335166f012d` | clean | Browser regression | Verifies label inclusion and the `helios-label-layer` in SVG figure export. |
| `tests/gpuForceLayout.test.js` | 132882 | `336945a1fbf59a61317d718652c9e8ec4dbdfe83a794191d6bf84b4ae875e59c` | modified | Cross-system unit test | Covers layout/readback paths that trigger label refreshes. |
| `tests/graphFilter.test.js` | 13181 | `dc8bbc443f492d68936d5bcd86961eed6c1752ce6071b899c597722b753cade7` | modified | Cross-system unit test | Covers full label reselection when filtered render membership changes. |
| `tests/hoverBehavior.test.js` | 8945 | `6df33333099b9fd196ab9bfdb145b836eed8be12c8e25ac8aa7d9d5ddd49eb55` | clean | Cross-system unit test | Covers hover behavior policy interaction with label configuration. |
| `tests/interpolationPositioning.test.js` | 22772 | `88813bd4f3127a2dded71deb9c6082e5c6b950514f35aa6da53af9af4cb4ecce` | clean | Cross-system unit test | Covers label refresh reasons when interpolated position state changes. |
| `tests/labels-overlay.spec.js` | 20215 | `933a31f098669a14956e98f87957db407ee9b5815928da7f73396130bbe94617` | modified | Browser regression | End-to-end rejected-label probe for visible membership, hover separation, camera movement, churn, and debug counters. |
| `tests/labelsBehavior.test.js` | 7220 | `8c0908d6e3e2abac812e54834dd5a6397ca660bb1cef0c6da4f0ed7e010135d5` | modified | Focused unit test | Directly covers public behavior state, persistence, stability options, selected-only mode, and hover policy. |
| `tests/selectionBehavior.test.js` | 9109 | `abf258a96805d00996546ac2726e5ec8b9cd351d661028bf0db4a14dd9199e4a` | clean | Cross-system unit test | Covers selection-driven transitions between automatic and selected-only labels. |
| `tests/svgLabelPositionSource.test.js` | 89767 | `677833d75eaac514477704ea2600cb3e380fb33ee565eb91bd38650e78b7385c` | modified | Focused unit test | Directly covers position providers, filtered membership, large-graph progressive ranking, camera/layout stability, transition pools, collision logic, lifecycle, hover overlay, sparse GPU snapshots, text layout, and debug bounds. |

## Helios integration map at capture time

The mirrored files retain these exact integration points for historical comparison:

- `src/Helios.js:3432` constructs `SvgLabelController` directly in `Helios`.
- `src/Helios.js:6153`, `6750`, `7028`, `7112`, `8722`, `9132`, `9191`, `9481`, `9530`, `9669`, `9840`, `10459`, `10463`, `11729`, `13226`, `13253`, `13298`, `13432`, `14134`, `14191`, and `14223` scatter label-specific reselection reasons across renderer, filter, network, layout, state, and position paths.
- `src/Helios.js:8788` calls the controller from the scheduled render loop.
- `src/Helios.js:8149-8188` reads controller configuration and asks the controller for an SVG snapshot during figure export.
- `src/Helios.js:12205-12229` implements the behavior/controller label facade, while `12824-13120` exposes legacy convenience and stability accessors.
- `src/Helios.js:15572` forwards camera movement, `15715-15754` forwards hover invalidation, and `15877-15878` destroys the controller.
- `src/behaviors/LabelsBehavior.js:146-153` attaches by reading and applying private Helios controller state; `561-707` owns the public facade, mode/source configuration, and hover policy.
- `src/behaviors/interactionShared.js:178-188` routes hover state into label policy; `src/behaviors/SelectionBehavior.js` routes selection display policy into ranked/selected-only configuration.
- `src/delegates/GpuForcePositionDelegate.js:6815` reaches through `context.helios._labels` after a delegate readback, creating a private cross-module coupling.
- `src/ui/HeliosUI.js:118-144` maps legacy state keys and `4006-4487` builds the label UI; `src/ui/panels/panelSchema.js:326-442` exposes the label and rejected stability controls.

These points document the rejected ownership shape; they are not requirements for the replacement.
