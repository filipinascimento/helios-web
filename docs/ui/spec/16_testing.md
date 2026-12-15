# Testing

How the library is tested: the kinds of test, where each lives, how a check of the specifications becomes a test, which tests are generated, what is ported from the mockup and from the current library, and what "done" means for a component, a view and a phase.

The specifications hold 792 numbered checks. This file does not repeat them. It says how they are run.

- **Current:** the library's tests at `489f14a`: 218 files in `tests/`, run by `node --test tests/*.test.js` (`npm test`) and by Playwright over `tests/**/*.spec.js` (`npm run test:e2e`), with the projects `chromium`, `chrome-ci` and `chromium-webgpu-headed` ([`package.json`](https://github.com/filipinascimento/helios-web/blob/489f14a/package.json), [`playwright.config.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/playwright.config.js)).
- **Mockup:** 27 scripts in [`heliosweb-dev/tests`](https://github.com/filipinascimento/heliosweb-dev/tree/f7f29cd/tests), 3,676 lines, each run against the Studio page in the engine named by `ENGINE` (`chromium`, `webkit` or `firefox`).
- **Master plan:** section 8, which this file replaces in detail.

## Contents

| # | Part |
| --- | --- |
| 1 | [Kinds of test](#1-kinds-of-test) |
| 2 | [Files, commands and engines](#2-files-commands-and-engines) |
| 3 | [From a check to a test](#3-from-a-check-to-a-test) |
| 4 | [Fixture pages](#4-fixture-pages) |
| 5 | [How a browser test is written](#5-how-a-browser-test-is-written) |
| 6 | [Generated tests](#6-generated-tests) |
| 7 | [Accessibility](#7-accessibility) |
| 8 | [Performance and size](#8-performance-and-size) |
| 9 | [Ported tests](#9-ported-tests) |
| 10 | [Comparing with the mockup by eye](#10-comparing-with-the-mockup-by-eye) |
| 11 | [Continuous integration](#11-continuous-integration) |
| 12 | [Definitions of done](#12-definitions-of-done) |
| 13 | [Open questions](#13-open-questions) |

---

> **As built, 2026-12-15: the suite is smaller than this file plans.** The owner asked for a suite of a manageable size after a complete run had grown to about 6,900 test runs. The interface browser specs now hold 293 tests (1,247 before) and run on Chromium by default; the specs that walked the accessibility tree, the spec generated from the view tables (6.1) and the coverage of check ids (3 and 6.5) are deleted, with the unit tests and scripts that enforced them. **A check id in files 02 to 15 describes a behaviour; it no longer means a test with that id exists.** A change adds a few focused tests, on Chromium, and runs the spec files it touches and `npm test`; the complete matrix is run only when the owner asks. The rows "The size of the test suite" and "What the cut left without a browser test" of [18](18_as_built.md) have the details.

## 1. Kinds of test

| Kind | Runs in | Tests | Examples |
| --- | --- | --- | --- |
| **Unit** | Node, no DOM | models and pure functions | the arrangement model, the table window, slider scales, tab overflow, cord physics, theme resolution and contrast, registries, the settings store against `MemorySettings` and a real `HeliosStateManager`, the document controller against `MemoryCatalog`, the table parser, the name map of 0.12 |
| **Component** | Playwright, the gallery page | one component alone: geometry, keyboard, roles and names, every theme, touch size | every check of files 03 to 10 that names an element |
| **Integration** | Playwright, the workspace page with a real Helios instance (WebGL first) | a view or the shell acting on the engine | every check of files 11 to 13, the ported mockup scripts |
| **Source rules** | Node, reads `src/ui` | the fourteen rules of [01, section 19](01_architecture.md#19-checks-for-the-foundation). The import table of rules-01 includes the boundary of the deprecated layer: nothing outside `src/ui/compat/`, `HeliosUI.js` and the entries imports from `compat/` (compat-layer-03) | no colour literal in a style file; no global lookup; one element class per file |
| **Generated** | Node and Playwright | tables of the specifications turned into tests (section 6) | every bound row of a view writes its key; every deprecated name resolves |
| **Compatibility** | Node and Playwright | the deprecated layer and the frozen tests of 0.12 | [14, sections 13 and 14](14_compatibility.md#13-the-librarys-own-tests) |
| **Types** | `npm run types:check` | the declarations generated from JSDoc, for both entries | |
| **Performance and size** | `scripts/performance`, bundle analysis | the rules of [01, section 16](01_architecture.md#16-performance-rules) and the budgets of section 8 | |

Rules:

1. **Logic is tested without a DOM.** A component's model is a plain class or function in its own module, so that its rules run in Node in milliseconds. The library's current tests build fake DOM objects in Node in a few places (`tests/quick-controls.test.js`, `tests/interfaceMobileUi.test.js`); new tests do not. What needs a DOM is a browser test.
2. **Behaviour is tested in three engines.** A component test runs in Chromium, WebKit and Firefox, because the mockup's defects were found that way: scroll bar gutters, popover placement and backdrop filters differ between them.
3. **Tests assert facts, not pictures.** Alignment, sizes, roles, names, state and engine effects are asserted as numbers and strings. No test compares a screenshot with a stored image. **Current** convention of the repository; the mockup's scripts follow it.
4. **A test that needs the renderer uses WebGL first**, as the repository's instructions say. WebGPU runs are headed, local, and may skip.

---

## 2. Files, commands and engines

Tests stay flat in `tests/`, which is what the two existing commands pick up. Names start with `ui-`, then the prefix of the checks they hold.

| Pattern | Kind | Example |
| --- | --- | --- |
| `tests/ui-<area>-<part>.test.js` | unit | `tests/ui-docks-model.test.js` |
| `tests/ui-<area>-<part>.spec.js` | component or integration | `tests/ui-controls-switch.spec.js`, `tests/ui-views-scene.spec.js` |
| `tests/ui-source-rules.test.js` | source rules | |
| `tests/ui-generated-*.test.js`, `tests/ui-generated-*.spec.js` | generated | `tests/ui-generated-views.spec.js` |
| `tests/ui-compat-*.test.js`, `tests/ui-compat-*.spec.js` | the deprecated layer | `tests/ui-compat-factories.spec.js` |
| `tests/fixtures/ui-*.html` | fixture pages | section 4 |

Commands. The existing ones keep their meaning; three are added.

| Command | Runs |
| --- | --- |
| `npm test` | every `tests/*.test.js`, the interface's unit, source rule and generated tests included |
| `npm run test:e2e` | every `tests/**/*.spec.js` in the default project |
| `npm run test:ui` **New** | `node --test tests/ui-*.test.js`: the interface's Node tests alone, for a fast loop |
| `npm run test:ui:e2e` **New** | `playwright test tests/ui-` in the project `chromium` only. **As built (2026-12-15):** the other engines are no longer part of a default run; `npm run test:ui:e2e:browsers` sets `HELIOS_UI_BROWSERS=1` and runs `webkit`, `firefox` and `chromium-classic-scrollbars`, when someone asks for them. |
| `npm run test:ui:checks` **New** | the coverage report of section 3 |
| `npm run types:check` | both declaration outputs |

Playwright projects added to `playwright.config.js`:

| Project | Engine | Runs | Why |
| --- | --- | --- | --- |
| `webkit` | WebKit | `tests/ui-*.spec.js` | Safari is where glass, popovers and scroll hints differ most |
| `firefox` | Firefox | `tests/ui-*.spec.js` | scroll bar gutters and `:has` fallbacks |
| `chromium-classic-scrollbars` | Chromium with overlay scroll bars turned off | the scroll, table and dock specs | a classic scroll bar takes width; the mockup's `scroll-hints.mjs` and `inner-scroll.mjs` exist because of it |

The engine's own specs keep running in `chromium` only, as today.

---

## 3. From a check to a test

Every check in the specifications has an id, a statement and a way to verify it.

| File | Prefixes | Checks |
| --- | --- | --- |
| [01_architecture.md](01_architecture.md) | `core-*` (12 groups), `rules` | 59 and 14 |
| [02_themes_and_tokens.md](02_themes_and_tokens.md) | `theme` | 21 |
| [03_controls.md](03_controls.md) | `controls-*` | 93 |
| [04_settings.md](04_settings.md) | `settings-*` | 50 |
| [05_panels.md](05_panels.md) | `panels-*` | 67 |
| [06_windows_and_overlays.md](06_windows_and_overlays.md) | `windows-*` | 60 |
| [07_docks_and_arrangement.md](07_docks_and_arrangement.md) | `docks-*` | 66 |
| [08_bars_and_tools.md](08_bars_and_tools.md) | `bars-*` | 62 |
| [09_data_and_charts.md](09_data_and_charts.md) | `data-*` | 61 |
| [10_editors.md](10_editors.md) | `edit-*` | 70 |
| [11_views_project_and_data.md](11_views_project_and_data.md) | `views-view`, `views-workspace`, `views-data`, `views-inspect`, `views-analyze` | 46 |
| [12_views_appearance_and_output.md](12_views_appearance_and_output.md) | `views-mapping`, `views-layout`, `views-scene`, `views-export` | 36 |
| [13_shell_and_documents.md](13_shell_and_documents.md) | `shell-*` | 49 |
| [14_compatibility.md](14_compatibility.md) | `compat-*` | 22 |
| [15_extending_and_reuse.md](15_extending_and_reuse.md) | `extend` | 16 |
| | **Total** | **792** |

Rules:

1. **The id is in the test's title.** `test('controls-switch-03: Space toggles and dispatches one helios-change', ...)`. One test may cover several ids (`'docks-row-01, docks-row-02: ...'`); one id may need several tests.
2. **The list of checks is data.** `scripts/ui-checks.mjs` reads the specification files and writes `tests/ui-checks.json`: for each check its id, file, statement, the "How to verify" text and a kind (`unit`, `browser`, `generated`, `review`). The kind is derived from the text and can be set by hand in a small override file. The JSON is committed, so a change to a specification shows up as a diff in review.
3. **Coverage of checks is itself a test.** `npm run test:ui:checks` lists every id of the JSON with the test titles that name it. In CI it fails when a check of a finished phase has no test, and when a test names an id that does not exist. Checks of kind `review` are exempt and are listed in the phase's review notes (section 10).
4. **A check that turns out wrong is changed in the specification**, in the same pull request as the test, with the reason. A test is never written to pass against behaviour the specification does not describe.
5. **Where the specifications live.** They move from `Future/helios_ui/` to `docs/ui/spec/` when the work starts ([17](17_phases_and_tasks.md)), so that the script, the links and the reference pictures are in the repository that is tested.

---

## 4. Fixture pages

The repository prefers a fixture page to the app's root. Each page is static, loads the built library, and exposes what a test needs on `window.__ui`.

| Page | Shows | Parameters |
| --- | --- | --- |
| `tests/fixtures/ui-gallery.html` | one component alone inside a `helios-scope`, from the gallery's own entries (`docs/ui-gallery/entries/*.js`), so that the gallery and the tests cannot drift apart | `?component=switch&state=changed&theme=dark&size=touch&dir=ltr` |
| `tests/fixtures/ui-workspace.html` | the `studio` preset over a Helios instance with a fixed network: the 34 node, 78 edge club network and, with `?network=large`, a generated network of 100,000 nodes with a fixed seed | `?renderer=webgl&preset=studio&panel=scene&tab=camera&theme=dark&storage=off` |
| `tests/fixtures/ui-external.html` | parts mounted in a host layout with `preset: 'none'` ([15, section 4](15_extending_and_reuse.md)) | |
| `tests/fixtures/ui-two-copies.html` | two builds of the library on one page | |
| `tests/fixtures/ui-two-workspaces.html` | two Helios instances, two workspaces, two themes | |
| `tests/fixtures/ui-isolated.html` | `isolate: true` inside a page with hostile global styles (`* { box-sizing: content-box; font: 20px serif }`, `button { all: unset }`) | |
| `tests/fixtures/ui-compat-*.html` | the 0.12 pages of [14, section 14](14_compatibility.md#14-checks): the guide's quick start, `ui: true`, a panel list, the standalone panel | |
| `tests/fixtures/ui-state-0.12.json`, `ui-sessions-0.12/`, `ui-network-0.12.zxnet`, `studio.helios-workspace` | data written by 0.12.1 and by the mockup | captured once from `489f14a` and `f7f29cd`; the capture script is committed beside them |

Rules:

1. A page signals readiness with `data-ready` on the workspace element, or `window.__ui.ready` for the gallery. Tests wait for it and never sleep for a fixed time.
2. A page fails loudly: any `pageerror` fails the test that loaded it, as 24 of the mockup's 27 scripts do (`workspace-navigation.mjs` lines 12 to 13 and 70). A console error fails it too. **New**; the mockup's scripts do not watch the console.
3. The workspace page takes its storage from a fresh browser context per test, so tests do not share sessions.
4. Fixture networks are deterministic: fixed files or generators with a fixed seed, and positions set, so that geometry assertions about the canvas do not depend on a running layout.

---

## 5. How a browser test is written

1. **Locators, in order of preference:** role and accessible name (`getByRole('switch', { name: 'Shaded' })`); then label (`getByLabel('Workspace name')`); then the documented hooks below; then an existing `data-testid`. Never a class of the internal DOM.

   | Hook | On | Meaning |
   | --- | --- | --- |
   | `helios-panel[panel-id="scene"]` | a panel | the view it shows |
   | `helios-dock[side="left"]`, `helios-dock-row[side="top"]` | a dock | its side |
   | `[role="tab"]` with its name, `[role="tabpanel"]` | tabs | |
   | `helios-setting-group[group-id="shading"]` | a group | its id ([04](04_settings.md)) |
   | `helios-setting[key="..."]` | a setting | its state key |
   | `data-state` | the save button, a tool, a notice | its state |
   | `data-ready`, `data-empty`, `data-layout`, `data-narrow`, `data-touch` | the workspace | [13, section 2](13_shell_and_documents.md#2-heliosworkspace) |

   These hooks are public: they are listed in the documentation and changing one is a breaking change.

2. **The 58 `data-testid` values** the current specs use move to the equivalent new control, so that the ported specs of [14, group B](14_compatibility.md#13-the-librarys-own-tests) change as little as possible. A list, `tests/ui-testids.json`, maps each to its new element and is checked by a test.
3. **Geometry** is read with `getBoundingClientRect` in the page and compared with a tolerance: 0.5 pixel for alignment (two edges that must coincide), 1 pixel for a size taken from [`reference/metrics.json`](reference/metrics.json), exact equality for a computed style that comes from a token. A test states which of the three it uses.
4. **Tokens** are asserted by reading the computed custom property and the computed style that uses it, in each theme, never by a colour literal in the test.
5. **Pointer work** uses real pointer events through Playwright's mouse and touch, with intermediate moves, because the drag code depends on movement thresholds. A drag test asserts the state at the start, in the middle (guides shown) and at the end.
6. **Keyboard work** presses keys and asserts focus by role and name, then asserts state. Every component has one keyboard test that does not use the pointer at all.
7. **Engine effects** are asserted on the engine (`await page.evaluate(() => helios.nodeSizeScale())`), on `helios.states`, and where the check asks for it on the canvas through the probes the repository already has (`tests/fixtures/harness.js`).
8. **Time** is controlled: tooltips, notices and drafts use timers a test can advance (`page.clock`), so that no test waits 3.2 seconds for a notice to leave.
9. **Three sizes** are standard: 1440 by 900 (desktop), 1100 by 800 (desktop with `data-narrow`, which starts at 1180 wide) and 390 by 844 (phone, with touch). Most of the mockup's scripts run at 1440 by 900 and its phone scripts at 390 wide. A component test runs at the first; layout tests at all three. A ported script keeps the sizes it used.
10. **Each test cleans up by closing its context.** No test depends on another's storage or arrangement.

---

## 6. Generated tests

A table in a specification is only useful if the code cannot drift from it. Five tables are turned into tests by small scripts.

### 6.1 View tables

The tables of files 11 and 12 list, per tab, every control with its group, label, state key, default, range and status. The view classes carry the same facts in code (`static keys`, the settings entries, the group ids).

- `scripts/ui-view-tables.mjs` extracts the rows of the specifications into `tests/ui-view-tables.json`.
- `tests/ui-generated-views.spec.js` opens each view and each tab on the workspace page and, for every row with the status **Bound**:
  1. finds a control with that label inside the group with that id;
  2. checks its value against the default of the row (on a workspace with no overrides);
  3. writes a second valid value through the control and reads the state key from `helios.states`;
  4. writes the first value back through `helios.states` and reads the control: a bound control follows the engine;
  5. checks that the row's mark appears after step 3 and that reset removes it.
- For a row with the status **Stored only** it checks that the key is written and that nothing claims an engine effect; for **Current only** and **New** rows it checks presence and label.
- A row the script cannot test (a control with a custom editor, such as the mapping board) names the hand-written test that covers it in an override file. A row with neither fails.

### 6.2 State key parity

Decision D6 of the master plan: a control ships only when a `helios.states` key backs it, and every key a user could want has a control or a recorded reason.

`tests/ui-generated-parity.test.js`, in Node, with a real `HeliosStateManager` and the behaviours registered:

1. Every key registered with user-facing metadata is covered by the `static keys` of at least one built-in view (a key or a prefix; [11, section 1](11_views_project_and_data.md#1-heliosview)), or is in a short list, `src/ui/views/not-shown.js`, with a reason (`'internal'`, `'set from code only'`). A view may hold a key it draws no control for, such as the legend placements; its table says so.
2. Every key a view claims is registered. A view cannot claim a key that does not exist, so a control cannot save a value that changes nothing.
3. Every key named by one of the seven `*_PANEL_SCHEMA` constants is shown by the matching view ([04, section 8](04_settings.md#8-heliossettingsview-and-the-schema)).
4. Every key the specifications mark "to register" (core change C5) is registered. The list of those keys is extracted from files 11 and 12 with the tables.

The test fails when the engine gains a setting and no view shows it, which is the drift the current panels have.

### 6.3 Compatibility list

From [14](14_compatibility.md): every exported name, option, member, factory, panel name and kept class is extracted into `tests/ui-compat-list.json`. `tests/ui-compat-names.test.js` checks that each exists and that each deprecated one warns once and names its replacement (compat-layer-01, 02).

### 6.4 Components, gallery and strings

`tests/ui-generated-components.test.js`: every element class exported from `src/ui/index.js` has a tag, a gallery entry, a JSDoc block marked `@public`, and a section in a specification file with the same class name; every string key used in the source exists in the catalogue and every catalogue key is used ([01, section 13](01_architecture.md#13-strings)); every icon name used is registered.

### 6.5 Check coverage

Section 3, rule 3.

---

## 7. Accessibility

Every component section has an Accessibility part. They are tested in four ways.

| What | How |
| --- | --- |
| **Roles and names** | Each component test locates its parts by role and name, so a missing role fails the test before any assertion. A generated test walks the gallery and asserts that every focusable element has an accessible name and that no two controls in one group share a name; that every group (`role="group"`, `fieldset`) has a name; and that no control stands inside a heading or inside a button. The platform's own tree (macOS, `chrome://accessibility`) is read for what the page cannot show: that a menu is a menu with its items as children, that a heading is its title alone, that no dialog holds a landmark of the page (`tests/ui-a11y-platform-structure.spec.js`). |
| **Keyboard** | One pointer-free test per component (section 5, rule 6); one per view that reaches every control with Tab and the arrow keys; `F6` moves between panels ([05](05_panels.md#keyboard)); Escape closes the innermost overlay and returns focus ([01, section 11](01_architecture.md#11-focus)). |
| **Contrast** | Computed in Node from the tokens of each theme, for every pair of the table in [02, section 6.2](02_themes_and_tokens.md#62-measured-contrast-of-the-built-in-themes): each ratio reaches the value in its "Required" column (4.5 for text, 7 for `fg` in high contrast, 3 for the mark and for borders where the table asks). Translucent values are composited as check theme-02 says. |
| **Preferences** | Browser tests with `reducedMotion: 'reduce'` (theme-13), `forcedColors: 'active'` (theme-14), reduced transparency (theme-08), and touch (the heights of theme-12). **New:** one test per view at 200% text zoom, 1280 by 720, asserting that no control is clipped and no two controls overlap. Under forced colours the walk asks every control for a boundary in a system colour ([02, section 6.3](02_themes_and_tokens.md#63-forced-colours)): a border or an outline, or the stroked outer shape of a control drawn by a picture; its list of known gaps there is empty. |

A screen reader pass is a review item, not an automated test: once per phase gate, with VoiceOver in Safari, over the components of that phase, following the script in `docs/ui/spec/reference/screen-reader-script.md` (to be written in phase 1).

---

## 8. Performance and size

The rules are in [01, section 16](01_architecture.md#16-performance-rules). Each has a script under `scripts/performance`, next to the engine's own.

| Rule | Measurement | Passes when |
| --- | --- | --- |
| Start-up | time from `new HeliosUI` to `ui.ready` minus the same page without the interface, `studio` preset, no panel open, median of 9 runs | less than 50 milliseconds on the reference laptop; in CI, no more than 20% above the stored baseline of the same runner |
| Frame time with docks | median frame time of the million-node case with both docks open against docks closed | within 5% |
| Idle | a `PerformanceObserver` over 5 seconds with the workspace open and nothing moving | no long task, no forced layout, no running animation frame loop owned by the interface |
| Table | rows in the DOM while scrolling a 1,000,000 row table; calls to `withBufferAccess` per window read | fewer than 30 rows; one call per attribute shown |
| Buffers | a test that grows the WASM memory between two reads of an open table (it adds nodes and an attribute) | the values shown after the growth are right and nothing throws: every read is inside `withBufferAccess` and no view outlives the call ([01, section 16, rule 1](01_architecture.md#16-performance-rules); [09, section 1](09_data_and_charts.md)) |
| Lazy panels | the number of view tabs built after start-up with no panel open, and after opening one panel | none; one ([01, section 16, rule 6](01_architecture.md#16-performance-rules)) |
| Writes | state writes per frame while dragging a slider | at most one per key per frame ([01, section 7.2](01_architecture.md#7-settings-and-state-binding)) |

### Size

Measured at `489f14a`: the interface's source is 1,106,234 bytes in 28,447 lines (`src/ui/`), inside one bundle of 3,339,325 bytes (`dist/helios-web.es.js`). The mockup's Studio is 433,875 bytes in 11,373 lines.

| Budget | Passes when |
| --- | --- |
| The engine entry without the interface | `dist/helios-web.es.js` is smaller than at `489f14a` by at least 80% of the interface's share in it. The share is measured in phase 0 by building with `src/ui` stubbed out. |
| The interface entry | `dist/helios-web-ui.es.js` with every view is no larger than the 0.12 interface's share measured above |
| A page with `ui: false` | requests no interface chunk (network log of a fixture page) |
| A host that uses one control | a bundle that imports `HeliosSwitch` and `helios-scope` alone is under 10% of the interface entry. The bundle is built as a host builds it: without this package's configuration, with `helios-network` bundled and not left outside, and with the interface files free of side effects as `package.json` declares them |
| A host that imports the entry and uses nothing | keeps nothing of the library: the library does nothing at import |
| The deprecated layer | absent from a bundle that calls no deprecated name (compat-layer-04) |

The numbers are stored in `tests/ui-size-baseline.json` and a change of more than 3% in either direction must be explained in the pull request.

---

## 9. Ported tests

### From the mockup

All 27 scripts are ported. Each specification file has a "Tests to port" table that maps line ranges of a script to check ids; this is the index.

| Script | Lines | Ported into the checks of |
| --- | --- | --- |
| `adaptive-tabs.mjs` | 159 | [04](04_settings.md), [05](05_panels.md), [06](06_windows_and_overlays.md), [07](07_docks_and_arrangement.md) |
| `analysis.mjs` | 203 | [09](09_data_and_charts.md), [11](11_views_project_and_data.md) |
| `attribute-types.mjs` | 105 | [09](09_data_and_charts.md), [11](11_views_project_and_data.md) |
| `camera-orbit.mjs` | 125 | [04](04_settings.md), [05](05_panels.md), [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `data-table.mjs` | 171 | [01](01_architecture.md), [09](09_data_and_charts.md), [11](11_views_project_and_data.md) |
| `dimension-tool.mjs` | 129 | [01](01_architecture.md), [03](03_controls.md), [06](06_windows_and_overlays.md), [08](08_bars_and_tools.md), [12](12_views_appearance_and_output.md) |
| `dock-geometry.mjs` | 148 | [02](02_themes_and_tokens.md), [07](07_docks_and_arrangement.md) |
| `dock-push.mjs` | 135 | [07](07_docks_and_arrangement.md) |
| `dock-stability.mjs` | 210 | [02](02_themes_and_tokens.md), [07](07_docks_and_arrangement.md) |
| `float-fit.mjs` | 133 | [05](05_panels.md), [06](06_windows_and_overlays.md), [07](07_docks_and_arrangement.md) |
| `horizontal-panels.mjs` | 155 | [05](05_panels.md) |
| `inner-scroll.mjs` | 147 | [05](05_panels.md), [06](06_windows_and_overlays.md) |
| `layout-monitor.mjs` | 81 | [04](04_settings.md), [09](09_data_and_charts.md), [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `light-direction.mjs` | 215 | [03](03_controls.md), [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `light-orientation.mjs` | 75 | [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `mapping-cables.mjs` | 177 | [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `mapping-connectors.mjs` | 120 | [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `mapping-layers.mjs` | 109 | [03](03_controls.md), [10](10_editors.md), [12](12_views_appearance_and_output.md) |
| `network-overview.mjs` | 109 | [11](11_views_project_and_data.md), [12](12_views_appearance_and_output.md), [13](13_shell_and_documents.md) |
| `phone-sheet.mjs` | 155 | [06](06_windows_and_overlays.md) |
| `row-ends.mjs` | 142 | [07](07_docks_and_arrangement.md) |
| `scroll-hints.mjs` | 184 | [05](05_panels.md), [08](08_bars_and_tools.md) |
| `selection-filters.mjs` | 66 | [04](04_settings.md), [05](05_panels.md), [09](09_data_and_charts.md), [11](11_views_project_and_data.md) |
| `setting-marks.mjs` | 94 | [01](01_architecture.md), [03](03_controls.md), [04](04_settings.md) |
| `studio-extension-guide.mjs` | 62 | [01](01_architecture.md), [05](05_panels.md), [11](11_views_project_and_data.md), [13](13_shell_and_documents.md), [15](15_extending_and_reuse.md) |
| `studio-panel.mjs` | 195 | [05](05_panels.md), [07](07_docks_and_arrangement.md), [08](08_bars_and_tools.md), [11](11_views_project_and_data.md), [13](13_shell_and_documents.md) |
| `workspace-navigation.mjs` | 72 | [06](06_windows_and_overlays.md), [07](07_docks_and_arrangement.md), [08](08_bars_and_tools.md), [13](13_shell_and_documents.md) |

Rules for a port:

1. **Every assertion survives.** A port is reviewed with the script beside it: each `assert` of the script is found in a test of the port, or is listed with the reason it no longer applies (for example an assertion about the mockup's own database).
2. **Selectors change, meaning does not.** `#save[data-state="saved"]` becomes the button whose name ends in "Save workspace" ("Saved. Save workspace") with `data-state="saved"`; `.module[data-key=workspace]` becomes `helios-panel[panel-id="workspace"]`.
3. **Three engines.** A script that ran in one engine by default runs in three after the port.
4. **A port lands with the component it tests**, in the same pull request, so that the component is never merged with its mockup test still unported.
5. The mockup's scripts keep running against the Studio page in `heliosweb-dev` until the app switches (master plan D5), so the reference stays verified.

### From the current library

The 55 test files that touch the interface are grouped in [14, section 13](14_compatibility.md#13-the-librarys-own-tests): 23 pass unchanged, 28 are ported with locator changes only, 4 are replaced by named checks. The other 163 must pass unchanged at every phase gate.

---

## 10. Comparing with the mockup by eye

Numbers cannot say whether a panel looks right. The reference pictures can, with a person.

1. [`reference/capture_reference.mjs`](reference/capture_reference.mjs) drove the mockup to produce the 88 pictures of [`reference/`](reference/README.md) and the measurements. The same script takes a second target: the library's gallery and workspace pages, with a map from each picture's name to the way to reach the same state there.
2. It writes `reference/compare/index.html`: each pair side by side at the same size, with a slider to overlay them and the measured boxes of both from `metrics.json`.
3. At each phase gate a person reviews the pairs of that phase's components and records one of three verdicts per pair: same; different on purpose (with the entry of [14, section 12](14_compatibility.md#12-what-changes-on-purpose) or the open question that explains it); different by mistake (a defect to fix before the gate).
4. The verdicts are a file in the pull request of the gate (`docs/ui/spec/reviews/phase-N.md`), which is also where the `review` checks of section 3 are signed off.
5. Pictures are never an automated pass or fail (section 1, rule 3).

---

## 11. Continuous integration

| Job | Runs | Blocks a merge |
| --- | --- | --- |
| `unit` | `npm test` | yes |
| `types` | `npm run types:check` | yes |
| `ui-components` | `npm run test:ui:e2e`, four projects, sharded | yes |
| `e2e` | `npm run test:e2e:ci`, plus the ported integration specs in `chrome-ci` | yes |
| `ui-checks` | `npm run test:ui:checks` | yes, for finished phases |
| `ui-frozen` | fails when a group A test file of [14](14_compatibility.md#13-the-librarys-own-tests) differs from `489f14a` | yes |
| `ui-size` | builds, compares with `tests/ui-size-baseline.json` | yes above 3% without an explanation |
| `ui-performance` | the scripts of section 8 on a fixed runner | reports; blocks at phase gates |

Before a phase gate, and for any change the repository calls a major renderer or layout update, the full local list is run as the instructions say: `npm test`, `npm run test:e2e`, `npm run test:e2e:headed`, `npm run test:e2e:webgpu`.

---

## 12. Definitions of done

**A component** ([00, section 8](00_conventions.md#8-definition-of-done-for-a-component)): its own class file and style file; JSDoc marked `@public`; a gallery entry with every state; a unit test for its model; a browser test in three engines; every check of its section passing and named in a test title; the source rules passing; correct in the dark, light and high-contrast themes and in touch size; a line in `CHANGES.md` when users can see the change.

**A view**: all of the above, and: every row of its tables passes the generated test of section 6.1 or names its hand-written test; the parity test passes with its keys; its ported mockup scripts pass in three engines; its group B tests of the current library pass after their port; its override points are exercised by one test that subclasses it.

**A phase** ([17](17_phases_and_tasks.md)): every component and view of the phase is done; `npm run test:ui:checks` reports no uncovered check for the phase; the 163 untouched tests and the group A tests pass unchanged; the review of section 10 is recorded with no pair "different by mistake"; the performance and size jobs are within budget; the documentation of the phase's parts is written.

**The switch**: every phase is done; the checks of [14, section 14](14_compatibility.md#14-checks) pass; the projects of the master plan's section 11 have been built against the release candidate and their own tests pass or their changes are merged.

---

## 13. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Add `axe-core` as a development dependency for an automated accessibility scan of the gallery? | Yes, as a second net under the hand-written role, name and contrast tests, run in Chromium only and not allowed to replace them. It is a new development dependency, so it needs approval. |
| 2 | Three engines for every component test multiplies the run time by about three. | Keep three for component tests, which are fast and where the engines differ. Run integration tests in Chromium on every push and in all three at phase gates. |
| 3 | The start-up and frame budgets depend on the machine. | Keep absolute numbers for the reference laptop, named in `scripts/performance/README.md`, and relative baselines in CI. |
| 4 | Should the check list (`tests/ui-checks.json`) be generated in CI instead of committed? | Commit it. A specification change then appears in review as a change to the list. |
| 5 | Screenshot comparison is ruled out by the repository's convention. Would a few stored pictures of whole panels catch regressions the numbers miss? | Not as tests. The side by side review of section 10 covers it without the upkeep of stored pictures that differ by engine and font. |
