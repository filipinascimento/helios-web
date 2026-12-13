# Helios UI component library: specifications

This folder specifies the rebuild of the Helios interface as a library of reusable components inside `helios-web`: the controls, the settings rows, the panels, the windows, the docks, the bars, the editors, the eight built-in panels, the shell that holds them, and the layer that keeps the 0.12 API working.

It is a plan, and it is being implemented on the branch `helios-ui`. Where the code differs from a detail file, [18_as_built.md](18_as_built.md) says so.

| | |
| --- | --- |
| Summary and decisions | [`../helios_ui_component_library_plan.md`](plan.md), the master plan |
| Design reference | the Studio mockup, `heliosweb-dev` at commit `f7f29cd`, running at <https://dev.heliosweb.io/concepts/workspace/studio/> |
| Code baseline | `helios-web` 0.12.1, `origin/dev` at commit `489f14a` |
| Size | 18 files, about 11,900 lines; 792 numbered checks; 68 open questions, each with a recommendation; 88 reference pictures |
| Release | 0.13.0 makes the new interface the default and keeps the whole 0.12 API as a deprecated layer until 1.0 |

## Files

| File | What it specifies |
| --- | --- |
| [00_conventions.md](00_conventions.md) | How the specifications are written: sources, citations, names, the template of a component and of a view, the definition of done |
| [01_architecture.md](01_architecture.md) | Layers and import rules, `HeliosElement`, properties, element definition, styles, context, settings and state binding, registries, overlays, pointer, focus, layout mode, strings, icons, performance rules, packaging, a complete component from start to finish |
| [02_themes_and_tokens.md](02_themes_and_tokens.md) | Tokens, the dark, light and high-contrast themes, surface material, how a host defines a theme, old names |
| [03_controls.md](03_controls.md) | `HeliosControl` and every control: button, switch, segmented, select, number, slider, value control, interval, text, color, checklist, vector |
| [04_settings.md](04_settings.md) | The setting row, the bound setting, the mark and reset, groups, folds, the label column, the schema-driven view, the builder used by views |
| [05_panels.md](05_panels.md) | `HeliosSurface`, `HeliosPanel`, header, tabs with overflow, scroll area, columns, sections that open as panels, the panel registry, what a panel saves |
| [06_windows_and_overlays.md](06_windows_and_overlays.md) | Floating windows and their manager, the phone sheet, dialog, drawer, popover, menu, tooltip, notice |
| [07_docks_and_arrangement.md](07_docks_and_arrangement.md) | The frame of the workspace, the arrangement model, docks on four sides, resizers, dragging with the push rule, named arrangements, insets told to the engine |
| [08_bars_and_tools.md](08_bars_and_tools.md) | Bars, the tool contract, the canvas toolbar, the navigation rail, the status bar, commands and shortcuts |
| [09_data_and_charts.md](09_data_and_charts.md) | The data source over WASM buffers, the windowed table, attribute pickers and lists, the inspector grid, the rule editor, charts |
| [10_editors.md](10_editors.md) | The palette picker, the direction globe, the channel model, the mapping board with cords, the channel editor, the assignment table, the layout monitor |
| [11_views_project_and_data.md](11_views_project_and_data.md) | `HeliosView`, and the views Workspace, Network data, Inspect & select, Analyze: every tab, group, control, state key and default |
| [12_views_appearance_and_output.md](12_views_appearance_and_output.md) | The views Mapping & style, Layout, Scene & effects, Export, in the same form |
| [13_shell_and_documents.md](13_shell_and_documents.md) | `HeliosUI`, `HeliosWorkspace`, presets, start-up, the empty workspace, the document model, the catalogue over engine sessions, the workspace list, the dialogs that create or open, files and the host |
| [14_compatibility.md](14_compatibility.md) | Every part of the 0.12 API and what happens to it: exports, options, members, panel factories and names, class names, saved state, the library's own tests |
| [15_extending_and_reuse.md](15_extending_and_reuse.md) | What a host can rely on; recipes: a control on any page, panels in a host's layout, a new control, a new panel, a variation of a built-in component or panel, a tool, a theme, a plugin; the standard for a new component |
| [16_testing.md](16_testing.md) | Kinds of test, files and engines, how a check becomes a test, fixture pages, generated tests, accessibility, performance and size, ported tests, definitions of done |
| [17_phases_and_tasks.md](17_phases_and_tasks.md) | The thirteen phases with their tasks, the engine changes, which checks belong to which phase, the decisions each phase waits for |
| [18_as_built.md](18_as_built.md) | Where the code differs from the detail files, and why |
| [reference/](reference/README.md) | 88 pictures of the mockup, measured sizes, tokens, every setting of every tab, the engine's state keys, and the script that produced them |

## Reading order

| Reader | Read |
| --- | --- |
| Deciding whether to approve | the master plan; then [17](17_phases_and_tasks.md), sections 2, 3 and 6; then [14](14_compatibility.md), sections 2 and 12 |
| Using the library in another project | [15](15_extending_and_reuse.md); then the component's section |
| Implementing a component | [00](00_conventions.md), [01](01_architecture.md), [02](02_themes_and_tokens.md), then the component's section, then [16](16_testing.md), sections 3 and 5 |
| Implementing a built-in panel | the above, then [04](04_settings.md), [05](05_panels.md), section 1 of [11](11_views_project_and_data.md), and the view's section in 11 or 12 |
| Reviewing a pull request | the component's Checks table and [16, section 12](16_testing.md#12-definitions-of-done) |

## How to check an implementation against the mockup

1. **Open the reference.** Each component section starts with links to the mockup's source at the pinned commit and to its pictures in [`reference/images/`](reference/README.md). `reference/manifest.json` gives, for each picture, the mockup address and the steps that reach that state.
2. **Compare numbers.** Sizes and computed styles quoted in a section come from `reference/metrics.json`; token values from `reference/tokens.json`; the controls of each tab, with their defaults and ranges, from `reference/controls.json`; the engine's state keys from `reference/state-keys.json`.
3. **Run the checks.** Every section ends with a Checks table. Each check has an id, a statement and a way to verify it, and becomes a test whose title carries the id ([16, section 3](16_testing.md#3-from-a-check-to-a-test)).
4. **Port the mockup's test.** Each file ends with "Tests to port": the line ranges of the mockup's 27 test scripts that cover its parts ([16, section 9](16_testing.md#9-ported-tests)).
5. **Look.** At the end of a phase, the pictures of the mockup and of the implementation are put side by side and judged by a person ([16, section 10](16_testing.md#10-comparing-with-the-mockup-by-eye)). Tests never compare pixels.

Every statement about behaviour is marked **Mockup** (the design reference does this; the citation gives file and lines), **Current** (the 0.12 library does this) or **New** (neither does; the specification introduces it).

## What a host gets

- **Components that work alone.** Any control, row or panel can be placed on any page inside a `<helios-scope>`, with a theme, without a Helios instance ([15, section 3](15_extending_and_reuse.md)).
- **Binding and storage outside the workspace.** A built-in panel mounted in a host's own layout is still bound to the Helios instance, shows marks, resets, and saves with the session ([15, section 4](15_extending_and_reuse.md)).
- **Variations by subclass.** Every component and every built-in panel is a class in its own file with documented override points; a subclass registered under the same id takes the built-in's place ([15, sections 8 and 9](15_extending_and_reuse.md)).
- **One standard for new parts.** A new control, panel, tool, analysis method, theme or plugin follows the same contract as the built-in ones ([15, sections 5 to 13](15_extending_and_reuse.md)).
- **Themes.** Tokens, three built-in themes, and `defineTheme` for a host's own, applied to the whole interface or to a subtree ([02](02_themes_and_tokens.md)).
- **The 0.12 API, unchanged in behaviour, deprecated.** ([14](14_compatibility.md))

## Decisions that are still open

All 68 open questions are at the end of the file that raises them, with a recommendation the text already assumes. The fourteen that change what is built, and the phase each must be answered before, are in [17, section 6](17_phases_and_tasks.md#6-decisions-each-phase-waits-for).
