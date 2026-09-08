# Google-Maps-Style Dual Wheel and Pinch Zoom Plan

Date: 2026-08-02

Status: future implementation plan; no runtime changes are included in this document

Primary target: `helios-web`

## Decision

Helios should support all appropriate zoom input channels at the same time:

1. A mouse wheel zooms the graph.
2. A precision-trackpad pinch in Chromium zooms the graph through the browser's
   `wheel` event path, commonly identified by `ctrlKey === true`.
3. A physical touchscreen pinch zooms the graph through two concurrent Pointer
   Events.
4. Hybrid devices must not choose one mode at startup. Wheel and Pointer Event
   listeners stay attached together so a user can alternate between a mouse,
   trackpad, pen, and touchscreen without reconfiguration.

All accepted zoom inputs should feed one camera zoom primitive. The event
adapters may differ, but zoom limits, focal-point anchoring, camera-change
events, automatic-camera cancellation, hover suppression, layout interaction
pause, and render scheduling must be shared.

The first implementation should use standards-based Pointer Events plus
`WheelEvent`. It should not add a second independent zoom algorithm and should
not depend on startup capability tests such as `ontouchstart` or
`navigator.maxTouchPoints`. An optional WebKit `GestureEvent` adapter can be
evaluated later for macOS Safari trackpad coverage, behind explicit event-source
arbitration, after the standard paths are complete and manually verified.

## Executive Finding: Helios Already Has Both Basic Paths

This is not a greenfield feature. The active source already contains a partial
dual implementation:

- `src/rendering/Camera.js` attaches both `pointerdown` and non-passive `wheel`
  listeners.
- `Camera.handleWheel()` zooms 2D at the event's client point and dollies 3D.
- `Camera.handlePointerMove()` treats two active pointers as a combined
  centroid pan plus pinch distance ratio.
- `src/rendering/touchGestureMath.js` computes the touch centroid, distance,
  twist angle, and movement threshold.
- `src/layers/LayerManager.js` applies `touch-action: none` and
  `overscroll-behavior: none` by default, which is necessary for Helios to own
  touchscreen gestures instead of losing the pointer stream to browser
  viewport manipulation.
- `tests/camera.test.js` has unit coverage for 2D and 3D touch gestures.
- `tests/touch-gestures.spec.js` has synthetic Pointer Event coverage.
- `tests/wheel-gestures.spec.js` checks wheel propagation policy.

The implementation task should therefore harden, normalize, and unify the
existing paths. Adding an unrelated `gesturechange` listener or another zoom
formula would create double application and inconsistent camera semantics.

### Baseline verified during planning

The following commands passed on 2026-08-02 before this plan was written:

```text
node --test tests/camera.test.js
  9 passed

npx playwright test tests/wheel-gestures.spec.js tests/touch-gestures.spec.js \
  --project=chromium --reporter=line
  4 passed
```

These results prove the current synthetic paths exist. They do not prove that a
real Chrome precision-trackpad pinch, a real touchscreen pinch, delta-mode
normalization, focal-point stability, or cross-browser event arbitration works
correctly.

## Product Behavior Contract

### Required behavior

| Physical input | Browser event path | Helios behavior | Focal point |
| --- | --- | --- | --- |
| Mouse wheel | `wheel` | Zoom in/out | Mouse cursor |
| Chromium trackpad pinch | `wheel`, often `ctrlKey: true` | Zoom in/out | Reported gesture point |
| Touchscreen two-finger pinch | two Pointer Event streams | Zoom and allow centroid pan | Touch centroid |
| Touchscreen one-finger drag in 2D | one Pointer Event stream | Pan | Finger motion |
| Touchscreen one-finger drag in 3D | one Pointer Event stream | Rotate | Arcball |
| Touchscreen two-finger gesture in 3D | two Pointer Event streams | Dolly and pan | Existing 3D center-dolly policy initially |

The two zoom channels are additive capabilities, not mutually exclusive
configuration modes. “Pinch available” means the browser actually emits a
usable pinch-related event sequence. It must not mean Helios guessed the device
type at construction time.

### Interaction invariants

1. **One physical signal, one camera mutation.** A gesture must never be applied
   by both Pointer Events and a higher-level gesture adapter.
2. **Same scale convention.** A scale greater than `1` always means zoom in for
   the shared camera primitive, independent of the source event.
3. **Focal stability in 2D.** The world point below the cursor or touch centroid
   before a zoom remains below that same client point after the zoom, subject
   only to min/max zoom clamping.
4. **No device-mode lock.** Mouse wheel input must still work after touch input,
   and touch input must work after wheel input.
5. **No browser page zoom while Helios owns an accepted zoom gesture.** Accepted
   cancelable events call `preventDefault()` through a non-passive listener.
6. **No fake camera movement.** Zero, invalid, or fully clamped input may be
   consumed, but it must not emit a camera change or request an unnecessary
   render.
7. **Pointer-count transitions do not jump.** Adding the second touch, removing
   one touch, cancellation, or capture loss re-baselines the gesture before
   another transform is applied.
8. **Existing downstream behavior remains source-independent.** Wheel zoom,
   wheel-reported trackpad pinch, and pointer pinch all disable auto-fit as
   appropriate, pause dynamic layout when configured, invalidate stale hover
   reads, and schedule rendering through the current camera-change path.
9. **Renderer independence.** Input behavior is camera/DOM behavior and must be
   identical for WebGL2 and WebGPU.
10. **No frame-sized allocations.** Gesture handling should reuse small state
    objects and must not allocate graph-sized buffers or perform network access.

### Deliberate non-goals for the first implementation

- Do not change ordinary two-finger trackpad scrolling into map panning. The
  requested scope is dual wheel zoom plus pinch zoom. Trackpad pan can be a
  separate product decision.
- Do not add inertial zoom or kinetic panning.
- Do not change public camera pose serialization.
- Do not change min/max zoom or min/max distance defaults.
- Do not make 3D dolly cursor-anchored in the first patch. That is a separate
  ray/target policy and would change established 3D navigation.
- Do not hand-edit generated `src/index.d.ts`.
- Do not use Touch Events as a parallel fallback while Pointer Events are
  supported; doing both makes deduplication harder and is unnecessary for the
  currently supported browsers.

## Browser Event Model and Why the Dual Approach Is Necessary

### Touchscreens: Pointer Events

Touchscreen pinch is built from two concurrent Pointer Event streams. The
browser may otherwise take over viewport panning or zooming and issue
`pointercancel`. The Pointer Events specification therefore requires CSS
`touch-action` to declare ownership; calling `preventDefault()` only after a
gesture begins is not a substitute.

Helios already has the correct default direction:

```js
root.style.touchAction = suppressBrowserGestures ? 'none' : 'auto';
canvas.style.touchAction = suppressBrowserGestures ? 'none' : 'auto';
```

This should remain in `LayerManager`, because the browser needs the value before
the pointer stream starts.

### Mouse wheels and Chromium precision-trackpad pinch: WheelEvent

`WheelEvent` represents wheel-like motion from a mouse wheel or touchpad. Its
delta is not guaranteed to be pixels; `deltaMode` can represent pixels, lines,
or pages. Chromium commonly reports a precision-trackpad pinch through
`WheelEvent` with `ctrlKey === true`, even when the user is not holding the
physical Control key.

`ctrlKey` is a useful source heuristic and diagnostic field, not a reliable
device identity. A user can also physically press Control while using a wheel.
The initial behavior does not need perfect classification because both ordinary
wheel and pinch-wheel input zoom. Classification should influence tuning and
diagnostics, not decide whether zoom is allowed.

### Safari GestureEvent: optional, not the baseline

WebKit exposes proprietary `gesturestart`, `gesturechange`, and `gestureend`
events with an absolute `scale` relative to gesture start. On iOS, WebKit can
emit both low-level touch-related events and gesture events for the same
physical action. Registering an unconditional `gesturechange` handler beside
the current Pointer Event implementation risks double zoom.

The recommended order is:

1. Complete Pointer Event and WheelEvent support.
2. Test real macOS Safari trackpad behavior.
3. Add a WebKit adapter only if the standard wheel path does not provide the
   required trackpad pinch behavior.
4. When added, gate it behind an explicit gesture-source arbiter. Pointer pinch
   wins whenever two direct-touch pointers are active. The WebKit adapter must
   use incremental `currentScale / previousScale`, because `GestureEvent.scale`
   is absolute from gesture start.

## Current Code Path and Integration Map

```text
canvas Pointer Events ----------------------+
                                             |
canvas wheel events -------------------------+--> Camera state mutation
                                                  |
                                                  +--> Camera change listener
                                                       |
                                                       +--> request render
                                                       +--> disable auto-fit/follow
                                                       +--> coalesce camera:move
                                                            |
                                                            +--> hover invalidation
                                                            +--> label tracking
                                                            +--> layout pause/resume
```

Relevant ownership today:

| File | Current responsibility | Planned responsibility |
| --- | --- | --- |
| `src/rendering/Camera.js` | DOM listeners, pointer state, wheel scaling, camera mutation, change details | Keep listener lifecycle and camera state; delegate pure normalization; route all zoom through one primitive |
| `src/rendering/touchGestureMath.js` | Pointer sorting, centroid, first-two-pointer distance, angle, movement threshold | Keep pure touch geometry; add explicit valid pinch-ratio helper if useful |
| `src/layers/LayerManager.js` | Canvas/root creation, `touch-action`, overscroll, wheel blocker | Keep declarative browser-gesture ownership; clarify event consumption semantics |
| `src/Helios.js` | Renderer creation, camera listener, auto-camera cancellation, picking suppression | Forward any supported input options; keep one downstream path for all camera input |
| `src/behaviors/LayoutBehavior.js` | Detect pointer/wheel activity and pause/resume layout | Continue source-independent handling; extend only if gesture phases are added |
| `tests/camera.test.js` | Pure Camera behavior | Add normalization, anchoring, coexistence, cancellation, and no-op tests |
| `tests/touch-gestures.spec.js` | Synthetic touch gesture smoke tests | Add real Chromium touch injection and cross-input sequence tests |
| `tests/wheel-gestures.spec.js` | Wheel propagation and CSS containment | Add camera mutation, default prevention, delta mode, and trackpad-pinch-shaped wheel tests |
| `docs/README.md` | Browser gesture suppression note | Document dual input and precise suppression/opt-out semantics |

## Gaps in the Current Implementation

### 1. Wheel deltas are not normalized

Current code applies this directly:

```js
const scale = Math.exp(-event.deltaY * 0.001);
```

It ignores `event.deltaMode`. A line-mode delta of `3` and a pixel-mode delta of
`120` therefore produce very different zoom speeds even when they represent a
similar physical wheel action.

### 2. Input sources are not identified

All wheel input emits `type: 'wheel'`. This is sufficient for the current
downstream behavior, but it makes calibration and debugging real trackpad pinch
events difficult. Add a non-breaking detail such as
`inputSource: 'wheel' | 'trackpad-pinch' | 'touch-pinch'` while retaining the
existing `type` and `action` values.

### 3. Mutation and event consumption are coupled

`handleWheel()` always calls `preventDefault()`, always marks the camera dirty,
and always emits a camera interaction detail, including when the delta is zero
or the camera is already clamped. Event ownership should be decided separately
from whether the camera actually changed.

### 4. `suppressBrowserGestures: false` is ambiguous

The docs suggest this option can allow the page to scroll while the pointer is
over the graph. The Camera still calls `preventDefault()` for every wheel event,
so bubbling can occur without the browser default scroll occurring.

The implementation should define two distinct concepts:

- Whether Helios recognizes wheel/pinch as camera input.
- Whether accepted gestures are contained from ancestors and browser navigation.

Recommended compatibility policy:

- Keep `suppressBrowserGestures: true` as the default.
- Accepted zoom input always prevents its competing browser default.
- `suppressBrowserGestures` controls containment/propagation and declarative
  touch ownership.
- If applications must page-scroll over the canvas, provide or document a
  separate way to disable wheel zoom. Do not claim that bubbling an already
  canceled event restores page scrolling.

### 5. Some existing Camera input options are not forwarded publicly

`Camera` accepts `touchTwistEnabled`, `pointerMoveTolerancePx`, and
`touchMoveTolerancePx`, but renderer construction in `Helios` currently forwards
an explicit option list that does not include them. Any input configuration
introduced by this work must be normalized once and forwarded through both
initial renderer creation and renderer replacement.

### 6. Synthetic tests do not validate native gesture plumbing

The existing E2E tests dispatch constructed `PointerEvent` and `WheelEvent`
objects. This exercises Helios handlers but does not prove:

- the browser retains a real touch stream under the applied `touch-action`;
- pointer capture behaves correctly;
- default viewport zoom/scroll is suppressed;
- Chrome's real trackpad pinch event shape is calibrated;
- no browser emits overlapping input channels for one physical gesture.

### 7. Invalid anchors can poison camera state

`zoom2DAtClientPoint()` assumes finite `clientX` and `clientY`. A malformed or
programmatic wheel event without coordinates can make `pan2D` non-finite after
`zoom` was already changed. The shared zoom primitive should fall back to the
canvas center when coordinates are missing or invalid.

### 8. Multi-pointer policy is implicit

Gesture snapshots compute a centroid over all pointers but compute pinch
distance from the first two pointers sorted by ID. Three or more touches can
therefore combine inconsistent geometry. The first implementation should define
an explicit policy: use exactly the two oldest active touch pointers for pinch,
ignore extra touches for scale, and re-baseline when the controlling pair
changes.

### 9. Capture loss and lifecycle cleanup need explicit tests

`pointerup` and `pointercancel` are handled, but `lostpointercapture`, window
blur, destruction during an active gesture, and visibility changes are not part
of the acceptance suite. Stale active pointers can turn a later touch into an
unexpected multi-touch gesture.

## Recommended Architecture

### Keep the change small

Do not introduce a large general-purpose gesture framework. Camera input is
currently compact enough for one small pure helper module plus focused Camera
methods:

```text
src/rendering/
  Camera.js
  touchGestureMath.js
  zoomInputMath.js       # new, pure, no DOM ownership
```

`zoomInputMath.js` should normalize input values but must not know about Camera,
Helios, the renderer, or the graph.

### Pure wheel normalization

Proposed shape:

```js
export const WHEEL_DELTA_PIXEL = 0;
export const WHEEL_DELTA_LINE = 1;
export const WHEEL_DELTA_PAGE = 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeWheelDeltaY(event, {
  lineHeightPx = 16,
  pageHeightPx = 800,
  maxAbsDeltaPx = 1000,
} = {}) {
  const raw = Number(event?.deltaY);
  if (!Number.isFinite(raw) || raw === 0) return 0;

  const unit = event?.deltaMode === WHEEL_DELTA_LINE
    ? lineHeightPx
    : event?.deltaMode === WHEEL_DELTA_PAGE
      ? pageHeightPx
      : 1;

  return clamp(raw * unit, -maxAbsDeltaPx, maxAbsDeltaPx);
}

export function wheelDeltaToZoomScale(deltaPx, sensitivity = 0.001) {
  if (!Number.isFinite(deltaPx) || deltaPx === 0) return 1;
  return Math.exp(-deltaPx * sensitivity);
}

export function classifyWheelZoomSource(event) {
  return event?.ctrlKey === true ? 'trackpad-pinch' : 'wheel';
}
```

Notes:

- `deltaMode` constants should be local numeric constants so Node unit tests do
  not require browser globals.
- Clamp the normalized per-event delta before exponentiation to prevent one
  malformed event from jumping across the entire zoom range.
- Use the current viewport height for page-mode events.
- Start with one sensitivity for both wheel shapes unless manual hardware tests
  prove trackpad pinch needs a distinct value.
- If separate sensitivities are introduced, classify `ctrlKey` as a heuristic,
  not a claim of physical device identity.

### One shared camera zoom primitive

Refactor wheel and pinch adapters to produce a scale and focal point, then call
one mutation method:

```js
applyZoomScale({
  scale,
  clientX,
  clientY,
  inputSource,
  action,
  pointerCount = 0,
}) {
  if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return false;

  const anchor = this.resolveClientAnchor(clientX, clientY);
  const changed = this.mode === '2d'
    ? this.zoom2DAtClientPoint(anchor.x, anchor.y, scale)
    : this.dollyByScale(scale);

  if (!changed) return false;

  this._pendingChangeDetail = {
    origin: 'interaction',
    type: inputSource === 'touch-pinch' ? 'touch' : 'wheel',
    inputSource,
    action: this.mode === '2d' ? action : 'dolly',
    mode: this.mode,
    pointerCount,
  };
  this._needsUpdate = true;
  this.updateMatrices();
  return true;
}
```

The exact method name can follow local style. The important rule is that event
adapters do not directly mutate `zoom` or `distance` with separate formulas.

### Wheel adapter

```js
handleWheel(event) {
  if (!this.wheelZoomEnabled) return;

  // An accepted zoom gesture competes with page scroll/page zoom.
  if (event.cancelable) event.preventDefault();
  if (this.suppressBrowserGestures) event.stopPropagation();

  const deltaPx = normalizeWheelDeltaY(event, {
    lineHeightPx: this.wheelLineHeightPx,
    pageHeightPx: this.viewport.height,
  });
  const inputSource = classifyWheelZoomSource(event);
  const sensitivity = inputSource === 'trackpad-pinch'
    ? this.trackpadPinchSensitivity
    : this.wheelZoomSensitivity;
  const scale = wheelDeltaToZoomScale(deltaPx, sensitivity);

  this.applyZoomScale({
    scale,
    clientX: event.clientX,
    clientY: event.clientY,
    inputSource,
    action: 'zoom',
  });
}
```

Use optional chaining or cancelability checks so unit-level event doubles do not
need to implement the full DOM Event interface.

### Touchscreen pinch adapter

Keep the current distance-ratio model, but make the controlling pointer pair and
re-baselining explicit:

```js
const previous = this._gestureSnapshot;
const next = this._syncGestureSnapshot();

if (next.touchCount >= 2) {
  const scale = previous.distance > MIN_PINCH_DISTANCE_PX
    ? next.distance / previous.distance
    : 1;

  this.applyPanAndZoom2D({
    centroidDx: next.centroid.x - previous.centroid.x,
    centroidDy: next.centroid.y - previous.centroid.y,
    scale,
    clientX: next.centroid.x,
    clientY: next.centroid.y,
    inputSource: 'touch-pinch',
  });
}
```

Pan and zoom should still be committed as one camera change per pointer move.
The current order—translate the centroid, then zoom around the new centroid—can
be retained if the anchor-invariance tests prove it. Do not call
`updateMatrices()` once for pan and again for scale.

### Input-source arbitration

For the standard baseline there is no global “active device” state:

- Wheel events are accepted whenever wheel zoom is enabled.
- Pointer pinch is accepted when the controlling pair contains two touch
  pointers.
- Mouse and pen pointers do not accidentally form a pinch pair.

If a WebKit GestureEvent adapter is later added, introduce a narrow arbiter:

```js
{
  activeSource: null, // null | 'pointer-pinch' | 'webkit-gesture'
  webkitPreviousScale: 1,
  suppressWebkitUntil: 0,
}
```

Rules:

1. Two active direct-touch pointers claim `pointer-pinch` ownership.
2. `pointer-pinch` suppresses WebKit gesture changes for that physical sequence.
3. A WebKit gesture can claim ownership only when no direct-touch pinch is
   active.
4. `gestureend`, duplicate `gestureend`, blur, visibility loss, and destroy all
   clear ownership idempotently.
5. Do not use a broad time-based wheel suppression window unless real hardware
   testing demonstrates duplicate `wheel` plus `gesturechange` delivery. A
   guessed debounce could discard legitimate rapid device switching.

## Configuration and Public API Recommendation

The feature can ship with no new required option because both paths should be
enabled by default. If opt-outs or calibration are exposed, group them rather
than adding more unrelated top-level booleans:

```js
const helios = new Helios(network, {
  cameraInput: {
    wheelZoom: true,
    pinchZoom: true,
    wheelZoomSensitivity: 0.001,
    trackpadPinchSensitivity: 0.001,
    pointerMoveTolerancePx: 4,
    touchMoveTolerancePx: 8,
    touchTwistEnabled: false,
  },
  suppressBrowserGestures: true,
});
```

Recommended rollout:

- First patch: keep the current defaults and internal constants; add only the
  normalized shared behavior.
- Second patch only if demanded by applications: expose `cameraInput` through
  JSDoc/source annotations, renderer creation, renderer replacement, docs, and
  generated declarations.
- If `cameraInput.wheelZoom` is `false`, do not call `preventDefault()` for wheel
  solely on Camera's behalf. This is the correct escape hatch for page scrolling.
- If `cameraInput.pinchZoom` is `false`, decide whether one-finger custom touch
  navigation still requires `touch-action: none`; do not blindly switch all
  touch behavior to `auto` from a zoom-only flag.

`suppressBrowserGestures` should remain a containment policy, not an overloaded
master switch for all camera input.

## Detailed Implementation Phases

### Phase 0 — Freeze the behavior contract

1. Add this plan's required behavior table to the implementation issue/PR.
2. Confirm that both 2D and 3D retain wheel and pinch support.
3. Confirm that the first delivery does not include trackpad two-finger pan or
   3D cursor-anchored dolly.
4. Record real event samples from at least Chrome on macOS or Windows before
   tuning separate trackpad sensitivity.
5. Decide whether the first patch exposes `cameraInput` or keeps constants
   internal. The recommended choice is internal first.

### Phase 1 — Add pure zoom-input math

1. Create `src/rendering/zoomInputMath.js`.
2. Implement finite-number checks, `deltaMode` conversion, per-event clamping,
   exponential scale conversion, and wheel-source classification.
3. Add unit tests for pixel, line, and page modes; positive/negative/zero
   deltas; invalid values; clamping; and `ctrlKey` classification.
4. Keep this module free of DOM globals so it runs under `node --test`.

### Phase 2 — Unify Camera zoom mutation

1. Add a finite client-anchor resolver with a canvas-center fallback.
2. Make `zoom2DAtClientPoint()` and `dollyByScale()` the only low-level zoom
   state mutators.
3. Add one higher-level method that sets the interaction detail and updates
   matrices only when the state changed.
4. Route `handleWheel()` through normalized wheel math and the shared method.
5. Route two-pointer scale through the same scale convention.
6. Preserve existing `type`, `action`, `mode`, and `pointerCount` fields; add
   `inputSource` without breaking consumers.
7. Make event consumption explicit even when the camera is at its clamp, while
   suppressing false camera-change notifications.

### Phase 3 — Harden pointer gesture lifecycle

1. Track only touch pointers in the pinch pair.
2. Define and test the pair selection rule for more than two touches.
3. Re-baseline snapshots whenever the controlling pair changes.
4. Ignore distance ratios below a small finite epsilon.
5. Handle `lostpointercapture` in addition to `pointerup` and `pointercancel`.
6. Clear gesture state on destroy and, if needed, window blur/visibility loss.
7. Make listener attachment idempotent and listener removal symmetric.
8. Verify that adding/removing window listeners for multiple pointers does not
   leak or remove them while another pointer remains active.

### Phase 4 — Verify Helios integrations

1. Ensure `inputSource: 'trackpad-pinch'` still has `action: 'zoom'` in 2D or
   `action: 'dolly'` in 3D so `_disableAutomaticCameraControlFromInteraction()`
   keeps working.
2. Ensure pointer pinch continues to emit an action containing `pan` and/or
   `dolly` as appropriate.
3. Confirm `_scheduleCameraMove()` coalesces high-rate wheel and pointer input
   without dropping the final pose.
4. Confirm picking hover versions are invalidated synchronously on every real
   camera mutation, not on no-op input.
5. Confirm `LayoutBehavior` sees both input paths and resumes after its current
   idle delay.
6. Confirm label camera tracking receives the newest camera at render cadence
   during both wheel and pinch streams.
7. Confirm renderer replacement forwards identical input policy and does not
   leave listeners on the old canvas.

### Phase 5 — Expand browser tests

1. Extend the wheel fixture so it reports camera zoom/distance, camera events,
   `defaultPrevented`, ancestor event counts, and page scroll position.
2. Add a single test that performs wheel zoom and then touchscreen pinch on the
   same Helios instance, followed by another wheel zoom. This directly proves
   the two paths coexist.
3. Add a `ctrlKey: true` wheel sequence shaped like Chromium trackpad pinch and
   assert exactly one scale application per event.
4. Use `page.mouse.wheel()` for at least one native browser wheel path instead
   of only constructed events.
5. For Chromium, use a CDP `Input.dispatchTouchEvent` sequence or another real
   multi-touch injection mechanism so browser touch-action and pointer dispatch
   are exercised. Keep synthetic Pointer Event tests as fast handler-level E2E
   tests, but do not mistake them for native input coverage.
6. Run the core interaction tests under WebGL2 and add a focused `@webgpu` smoke
   test because input should be renderer-independent.
7. Add an embedded scroll-page case for the documented opt-out behavior.
8. Assert world-point anchoring numerically rather than only asserting that
   zoom increased.

### Phase 6 — Hardware validation and calibration

Automated browser tests cannot faithfully synthesize every precision-trackpad
gesture. Before release, manually test:

| Platform | Browser/input | Required observation |
| --- | --- | --- |
| macOS | Chrome + Magic Mouse or wheel mouse | Wheel zoom direction, speed, cursor anchor |
| macOS | Chrome + trackpad pinch | Smooth scale, no page zoom, no double application |
| Windows | Chrome + mouse wheel | Delta-mode/speed sanity |
| Windows | Chrome + precision touchpad pinch | Smooth scale and source diagnostics |
| Hybrid Windows device | Chrome + touchscreen, then mouse | Both paths work in one instance |
| Android | Chrome touchscreen | Two-finger pinch and centroid pan; browser viewport stays fixed |
| iOS/iPadOS | Safari touchscreen | Pointer stream retained; no double zoom |
| macOS | Safari trackpad | Determine whether WheelEvent is sufficient or optional GestureEvent is required |

Capture, for diagnostics only, event type, `deltaX`, `deltaY`, `deltaMode`,
modifier keys, client position, event frequency, and resulting log-scale delta.
Do not log graph data or retain high-volume diagnostics in production.

### Phase 7 — Optional WebKit adapter

Only execute this phase if macOS Safari hardware testing shows a real gap.

1. Capability-detect event support without disabling wheel or pointer listeners.
2. Attach `gesturestart/change/end` with `{ passive: false }` only where needed.
3. Store the previous absolute WebKit scale and convert each change to an
   incremental ratio.
4. Use event `clientX`/`clientY`, falling back to canvas center.
5. Apply the explicit source-arbitration rules above.
6. Prevent browser default only for accepted gesture ownership.
7. Remove all listeners in `destroy()`.
8. Add unit tests for absolute-to-incremental scale conversion, duplicate end,
   cancellation, pointer precedence, and no double mutation.
9. Add Safari manual evidence to the PR because Chromium Playwright cannot
   validate WebKit hardware trackpad delivery.

### Phase 8 — Documentation, changes, and release checks

1. Update `docs/README.md` with a concise input table.
2. Clarify the meaning of `suppressBrowserGestures` and the wheel-zoom opt-out.
3. Update root `README.md` only if onboarding or public options change.
4. Update source JSDoc if a public `cameraInput` option is added.
5. Run the declaration-generation workflow if public annotations change; do not
   edit `src/index.d.ts` manually. If generation is unavailable, record that as
   a tooling gap.
6. Add an entry to `CHANGES.md` because this is a user-visible interaction
   change.
7. Run the full required test matrix after implementation.

## Test Plan in Detail

### Unit tests: `tests/zoomInputMath.test.js`

- Pixel-mode deltas remain in pixels.
- Line-mode deltas use the configured line height.
- Page-mode deltas use the current viewport height.
- Positive delta produces a scale below `1`; negative delta produces a scale
  above `1`.
- Zero, `NaN`, `Infinity`, and absent delta return neutral scale.
- Extreme deltas clamp before exponentiation.
- `ctrlKey: true` classifies as `trackpad-pinch` without changing whether the
  event is accepted.
- Physical Control-wheel and trackpad pinch share safe behavior even though the
  source heuristic cannot distinguish them.

### Unit tests: `tests/camera.test.js`

- Wheel zoom preserves the 2D world point below an off-center cursor.
- Pointer pinch preserves the 2D world point below the moving centroid.
- Pixel, line, and page wheel inputs produce comparable configured movement.
- A trackpad-pinch-shaped wheel event emits `inputSource: 'trackpad-pinch'`.
- Wheel, touch pinch, and wheel again all mutate one Camera instance.
- A zero delta is consumed according to policy but emits no Camera change.
- Input at `minZoom`, `maxZoom`, `minDistance`, or `maxDistance` emits no false
  change when fully clamped.
- Missing/invalid client coordinates fall back to canvas center and never make
  `pan2D`, `zoom`, or matrices non-finite.
- Adding a second touch does not apply a jump before actual movement.
- Removing one touch re-baselines the remaining pointer.
- A third touch does not change the controlling pinch pair unexpectedly.
- Pen plus touch does not become a two-finger pinch.
- `pointercancel` and `lostpointercapture` clear the correct pointer.
- Destroy during a gesture removes global listeners and clears active state.
- 3D wheel and 3D pinch use the same zoom-in scale convention while preserving
  existing center-dolly behavior.

### Browser tests: `tests/wheel-gestures.spec.js`

- `page.mouse.wheel()` changes 2D zoom on the actual canvas.
- Zoom is centered at the cursor within a numerical tolerance.
- Default configuration prevents ancestor scroll/back-navigation leakage.
- The opt-out contract is tested for both propagation and actual scroll, not
  only an ancestor listener count.
- A constructed line-mode wheel event exercises the normalization path.
- A `ctrlKey: true` wheel event changes zoom once and reports the expected
  source.
- A burst coalesces rendering/camera events while preserving the final pose.

### Browser tests: `tests/touch-gestures.spec.js`

- Real injected two-touch input changes zoom under `touch-action: none`.
- The page's visual viewport scale and scroll position remain unchanged.
- The touch centroid pans while pinch distance controls scale.
- Touch release does not synthesize a graph click after meaningful movement.
- Wheel works immediately before and after the touch sequence.
- Cancellation leaves the next gesture clean.
- Existing 3D rotate and dolly/pan behavior remains intact.

### Integration regression tests

- Auto-fit disables on both wheel and pointer pinch.
- Follow-target behavior follows the existing action-token policy.
- Layout pause-on-interaction activates and resumes for both paths.
- Hover is suppressed during gestures and requires the current documented fresh
  pointer movement to return after manual camera interaction.
- Camera persistence/autosave remains coalesced during high-rate gesture input.
- Label membership does not receive duplicate camera changes from one physical
  step.

### Required commands after implementation

```bash
npm test
npm run build
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
```

Focused commands during development:

```bash
node --test tests/zoomInputMath.test.js tests/camera.test.js
npx playwright test tests/wheel-gestures.spec.js tests/touch-gestures.spec.js \
  --project=chromium
```

## Acceptance Criteria

The implementation is complete only when all of the following are true:

1. Mouse wheel and touchscreen pinch work in the same Helios instance without a
   capability-mode switch.
2. Chrome precision-trackpad pinch zooms through the wheel path on tested
   hardware.
3. One physical gesture produces one camera scale application.
4. 2D zoom remains anchored under cursor/centroid within test tolerance.
5. Wheel delta modes are normalized and finite.
6. Invalid events cannot create non-finite camera state.
7. Zero/clamped input does not emit false camera movement.
8. Pointer-count changes and cancellation produce no jumps or stuck pointers.
9. Browser page zoom/scroll does not compete while Helios owns the accepted
   gesture under the default policy.
10. The page-scroll opt-out, if exposed, actually permits scrolling rather than
    merely permitting event bubbling.
11. Auto-fit, follow, layout pause, hover suppression, labels, rendering, and
    persistence observe the same camera interaction semantics for both paths.
12. WebGL2 and WebGPU camera results match for identical input sequences.
13. Listener attachment/removal is symmetric across initialization, renderer
    replacement, active-gesture destroy, and normal destroy.
14. No Touch Event fallback or unconditional WebKit GestureEvent handler causes
    duplicate input.
15. Focused and full test matrices pass, with real hardware observations
    recorded for trackpad behavior that automation cannot reproduce.

## Risks and Mitigations

### Risk: double zoom from overlapping browser event families

Mitigation: Pointer Events plus WheelEvent are the baseline. Add WebKit
GestureEvent only after proving a coverage gap, and give it explicit lifecycle
ownership/arbitration.

### Risk: inconsistent zoom speed across devices

Mitigation: normalize `deltaMode`, use exponential/log-scale math, clamp
pathological per-event deltas, and calibrate separate source sensitivity only
from recorded hardware data.

### Risk: scroll trapping in embedded pages

Mitigation: separate “wheel zoom enabled” from containment. Document that an
accepted wheel zoom must cancel the competing page-scroll default. Provide a
real wheel-zoom opt-out when page scrolling over the graph is required.

### Risk: focal drift during combined pinch and pan

Mitigation: test world-to-screen invariance at the moving centroid and apply the
combined transform once per pointer update.

### Risk: gesture jumps when fingers are added or removed

Mitigation: snapshot/re-baseline whenever the controlling pointer set changes;
never calculate a ratio across different pointer pairs.

### Risk: high-frequency event work harms rendering

Mitigation: event handling remains constant-time, graph-independent, and
allocation-light. Camera change/render requests continue through the existing
coalescing scheduler.

### Risk: public option sprawl

Mitigation: ship correct defaults first. Expose a grouped `cameraInput` object
only when a real integration needs tuning or opt-out controls.

## Rollout and Rollback Strategy

1. Land pure normalization and tests first.
2. Land shared Camera mutation and coexistence tests second.
3. Land pointer lifecycle hardening third.
4. Perform hardware calibration before changing default sensitivity.
5. Treat WebKit GestureEvent support as a separate patch so it can be reverted
   independently if duplicate delivery appears.
6. Preserve existing `type` and `action` event fields so downstream code can
   roll forward without coordinated breaking changes.
7. If a regression appears, the source adapter can be disabled while keeping
   the shared camera primitive and normalization work.

## Open Decisions With Recommendations

### Should ordinary trackpad two-finger scrolling pan or zoom?

Recommendation: keep the current behavior—wheel-like vertical input zooms—for
this task. Add map-style two-finger trackpad pan only under a separate,
explicitly tested interaction design.

### Should `ctrlKey` use a different sensitivity?

Recommendation: not initially. Record Chrome hardware deltas first. Split the
sensitivity only if the shared value cannot make both mouse wheel and trackpad
pinch usable.

### Should Safari GestureEvent ship in the same patch?

Recommendation: no. Test Safari hardware after the standards-based patch.
Add the proprietary adapter only if required and with arbitration tests.

### Should 3D pinch zoom toward the touch centroid?

Recommendation: preserve current center dolly in this work. Cursor/centroid
anchoring in perspective 3D requires ray-plane or target-depth policy and should
be designed separately.

### Should wheel events propagate at zoom limits?

Recommendation: default to continued containment while wheel zoom is enabled,
matching map-style interaction and preventing sudden page movement at a zoom
boundary. Applications that want page scroll should disable wheel zoom rather
than depend on boundary leakage.

## Standards and Browser References

- Pointer Events, including `touch-action`, pointer cancellation, and pointer
  capture: <https://www.w3.org/TR/pointerevents3/>
- UI Events `WheelEvent` and `deltaMode`: <https://www.w3.org/TR/uievents/>
- W3C UI Events discussion recording Apple trackpad pinch as `wheel` with
  `ctrlKey`: <https://lists.w3.org/Archives/Public/public-webapps-github/2024Oct/0088.html>
- Apple `GestureEvent` documentation, including absolute `scale` and gesture
  lifecycle: <https://developer.apple.com/documentation/webkitjs/gestureevent>

## Final Implementation Principle

Helios should not have a “mouse zoom system” and a separate “pinch zoom system.”
It should have one camera zoom operation with multiple browser input adapters.
That is the safest way to obtain the Google Maps-style dual interaction while
keeping camera state, scheduling, hover, labels, layout, and persistence
consistent.
