/**
 * Helios UI: the component library, the workspace shell and the themes.
 *
 * Import from `helios-web/ui`. No custom element is defined and nothing is
 * drawn on import: a page calls `defineHeliosUI()`, or a component defines
 * itself the first time the library creates it. The built-in controls and
 * components are entered in the default registry.
 */
import { registerBuiltins } from './builtins.js';

// Core
export { HeliosElement, createElement } from './core/HeliosElement.js';
export { HeliosScope } from './core/HeliosScope.js';
export { ScopeContexts } from './core/scopeContexts.js';
export { defineElement, defineElements, definedTagOf } from './core/define.js';
export { defineHeliosUI } from './defineHeliosUI.js';
export { HELIOS_UI_ELEMENTS } from './elements.js';
export { css, adoptStyles, adoptSheets, baseStyles, StyleHolder } from './core/styles.js';
export { provide, unprovide, requestContext, providedValue, contextOf, CONTEXT_REQUEST } from './core/context.js';
export { UIRegistry, RegistryCollection, defaultRegistry, registerPanel, SPEC_COLLECTIONS, KEYED_COLLECTIONS } from './core/registry.js';
export {
  normalizePanelSpec, panelTabs, usablePanelTabs, panelTabHasColumns, resolvePanel, MAIN_TAB,
  clampPanelWidth, normalizePanelDock, normalizePanelState, PANEL_WIDTH_RANGE, PANEL_DEFAULT_WIDTH, PANEL_DOCKS,
} from './core/panelSpec.js';
export { OverlayLayer, computePlacement, overlayForRoot } from './core/overlay.js';
export { TooltipService } from './core/tooltips.js';
export { PopoverStack } from './core/popovers.js';
export { dragSession } from './core/pointer.js';
export { rovingFocus, returnFocus, firstFocusable, activeElementOf } from './core/focus.js';
export { computeLayoutMode, observeLayoutMode } from './core/layoutMode.js';
export { resolveString, formatString, hasString } from './core/strings.js';
export { STRINGS_EN } from './core/strings.en.js';
export { icon, setIcon, iconPath, iconShapes, hasIcon, ICON_PATHS } from './core/icons.js';
export { createFpsThrottle, frameThrottle, debounce, nextFrame, DEFAULT_UI_SLIDER_FPS } from './core/timing.js';
export { nextUid } from './core/ids.js';
export { collectProperties, toKebabCase, isExplicit, setInternal } from './core/properties.js';

// Controls
export { HeliosControl } from './components/controls/HeliosControl.js';
export { HeliosButton } from './components/controls/HeliosButton.js';
export { HeliosIconButton } from './components/controls/HeliosIconButton.js';
export { HeliosSwitch } from './components/controls/HeliosSwitch.js';
export { HeliosModeSwitch } from './components/controls/HeliosModeSwitch.js';
export { HeliosSegmented } from './components/controls/HeliosSegmented.js';
export { HeliosSelect } from './components/controls/HeliosSelect.js';
export { HeliosSlider } from './components/controls/HeliosSlider.js';
export { HeliosNumberField } from './components/controls/HeliosNumberField.js';
export { HeliosValueControl } from './components/controls/HeliosValueControl.js';
export { HeliosInterval } from './components/controls/HeliosInterval.js';
export { HeliosTextField } from './components/controls/HeliosTextField.js';
export { HeliosSearchField } from './components/controls/HeliosSearchField.js';
export { HeliosColorField } from './components/controls/HeliosColorField.js';
export { HeliosCheckList } from './components/controls/HeliosCheckList.js';
export { HeliosVectorField } from './components/controls/HeliosVectorField.js';
export {
  LOG_POSITIONS, canUseLog, clamp, clean, coarseStep, defaultStep, fineStep, formatNumber, fromPosition, isInteger, lastDigitStep,
  optionalNumber, parseNumber, resolveRange, snap, snapToStep, toPosition,
} from './components/controls/numeric.js';
export { normalizeOptions, optionIndex, orderByOptions } from './core/options.js';
export { colorToHex, colorsEqual, readColor, writeColor } from './components/controls/color.js';
export { BUILTIN_CONTROLS, registerBuiltinControls } from './components/controls/kinds.js';

// Settings rows
export { HeliosSettingMark } from './components/settings/HeliosSettingMark.js';
export { HeliosSettingRow } from './components/settings/HeliosSettingRow.js';
export { HeliosSetting } from './components/settings/HeliosSetting.js';
export { HeliosSettingGroup, boundKeysIn } from './components/settings/HeliosSettingGroup.js';
export { HeliosDisclosure, DISCLOSURES_KEY } from './components/settings/HeliosDisclosure.js';
export { HeliosSettingNote } from './components/settings/HeliosSettingNote.js';
export { HeliosSettingsView } from './components/settings/HeliosSettingsView.js';
export { SettingsBuilder, ImplicitSettings } from './components/settings/SettingsBuilder.js';
export {
  humanizeControlLabel, normalizePanelSchema, panelSchemaKeys, panelSchemaSectionKeys, panelSchemaSectionStatus,
  panelSchemaStatus, resolvePanelItemLabel,
} from './components/settings/schema.js';

// Surfaces and windows
export { HeliosSurface } from './components/surfaces/HeliosSurface.js';
export { HeliosScrollArea } from './components/surfaces/HeliosScrollArea.js';
export { attachScrollHints, attachInnerScrollHints } from './components/surfaces/scrollHints.js';
export { HeliosColumns } from './components/surfaces/HeliosColumns.js';
export { HeliosPanelHeader } from './components/surfaces/HeliosPanelHeader.js';
export { HeliosPanel } from './components/surfaces/HeliosPanel.js';

// Bars
export { HeliosBar } from './components/bars/HeliosBar.js';
export { HeliosView } from './views/HeliosView.js';
export { HeliosSceneView, ORBIT_FOLD } from './views/HeliosSceneView.js';
export { HeliosLayoutView, LAYOUT_GROUPS } from './views/HeliosLayoutView.js';
export { HeliosMappingView } from './views/HeliosMappingView.js';
export { HeliosDataView } from './views/HeliosDataView.js';
export { HeliosInspectView } from './views/HeliosInspectView.js';
export { HeliosAnalyzeView } from './views/HeliosAnalyzeView.js';
export { HeliosExportView } from './views/HeliosExportView.js';
export { HeliosWorkspaceView } from './views/HeliosWorkspaceView.js';
export { AnalysisCollection, AnalysisBook, normalizeAnalysisMethod } from './core/analysisCollection.js';
export { BUILTIN_ANALYSIS_METHODS, ANALYSIS_STEP_BUDGET_MS } from './components/data/analysis/builtinMethods.js';
export {
  registerAnalysisMethod, analysisMethods, onAnalysisMethodsChanged, registerBuiltinAnalysisMethods,
} from './components/data/analysis/registration.js';
export { runAnalysis, reportState, analysisFingerprint, weightNames, WEIGHT_TYPES, LAST_RUN_KEY } from './components/data/analysis/runner.js';
export { BUILTIN_VIEWS, PanelId, registerBuiltinViews } from './views/builtinViews.js';
export { NOT_SHOWN_KEYS } from './views/not-shown.js';
export { HeliosTabBar } from './components/bars/HeliosTabBar.js';
export { HeliosToolbar } from './components/bars/HeliosToolbar.js';
export { CANVAS_TOOLBAR_LINKS, HeliosCanvasToolbar } from './components/bars/HeliosCanvasToolbar.js';
export { HeliosStatusBar, SAVE_STATES, STATUS_ITEMS } from './components/bars/HeliosStatusBar.js';
export { HeliosNavigationRail, RAIL_ACTIONS } from './components/bars/HeliosNavigationRail.js';
export { BUILTIN_TOOLS, DEFAULT_ZOOM_FACTOR, registerBuiltinTools } from './components/bars/builtinTools.js';
export {
  choosePointerTool, clearSelection, deleteSelection, fitActive, layoutRunning, pointerTool, selectionCount,
  switchDimension, toggleFit, toggleLayout, zoomView,
} from './components/bars/canvasActions.js';
export { HeliosPalettePicker } from './components/editors/HeliosPalettePicker.js';
export { HeliosDirectionGlobe } from './components/editors/HeliosDirectionGlobe.js';
export { HeliosLayoutMonitor } from './components/editors/HeliosLayoutMonitor.js';
export { HeliosChannelEditor, CHANNEL_DRAG_WRITES_PER_SECOND } from './components/editors/HeliosChannelEditor.js';
export { HeliosAssignmentTable } from './components/editors/HeliosAssignmentTable.js';
export {
  DEFAULT_CATEGORY_CAP, isSpecialNoneCategoryLabel, nextRangeBoundary, orderCategoricalEntries, spreadOver, suggestRangeBoundary,
} from './components/editors/assignments.js';
export {
  BUILTIN_CHANNEL_METHODS, CHANNEL_ENGINE_TYPES, applicableChannelMethods, createChannelMethods, draftOfConfig, engineDraftOf,
  listChannelMethods, normalizeChannelMethod, registerBuiltinChannelMethods, registerChannelMethod,
} from './components/editors/channelMethodRegistry.js';
export { HeliosMappingBoard } from './components/editors/HeliosMappingBoard.js';
export {
  CORD_CLASS, CORD_RATE, CORD_RETRACT_MS, CORD_SEGMENTS, CORD_SETTLE_STEPS, MappingCords, continuationPath, cordPath, cordSag,
  createMappingCords, relaxCord, restCurve, segmentLength,
} from './components/editors/MappingCords.js';
export {
  ATTRIBUTE_KIND_ICONS, BOARD_HEIGHT_MAX, BOARD_HEIGHT_MIN, BOARD_HEIGHT_STEP, attributeKind, cableEnd, channelColor,
  clampBoardHeight, clippedSide, connectorColors, edgeOffset, matchesQuery, mixedConnector, nearerEnd, rowStates,
} from './components/editors/boardModel.js';
export {
  CHANNEL_SCOPES, EDGE_STATE_ATTRIBUTE, LABEL_AUTO_CONTRAST, NODE_VISUAL_SOURCES, SHAPE_CYCLE, channelInfo, listChannels,
  unassignedSource,
} from './components/editors/channels.js';
export {
  MAPPING_METHODS, channelMethods, isEditableConfig, listSources, parseSource, sourceAttribute, sourceAttributeName, sourceOf,
} from './components/editors/channelSources.js';
export {
  CATEGORY_ORDERS, CATEGORY_STRING_LIMIT, CHANNEL_SCAN_BUDGET_MS, CHANNEL_SCAN_CHUNK, DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_PALETTE, DEFAULT_SCALE_PALETTE, DRAFT_ERRORS, DRAFT_TRANSFORMS, OVERRIDE_CONDITIONS, applyDraft,
  attributeExtent, configFromDraft, connectDraft, disconnectDraft, draftFromConfig, rulePredicate,
} from './components/editors/channelDraft.js';
export { HeliosTrace, TRACE_TICK_MS } from './components/charts/HeliosTrace.js';
export { TRACE_BOX, formatReading, tracePoints } from './components/charts/trace.js';
// The charts' formatNumber (rule 10.1.4) is exported under another name: controls/numeric.js already exports a formatNumber.
export { formatNumber as formatChartNumber, formatTick } from './components/charts/numbers.js';
export { DISTRIBUTION_MAX_BINS, distribution } from './components/charts/distribution.js';
export { summarizeDimension } from './components/charts/dimension.js';
export { COMMUNITY_TOP, summarizeCommunities } from './components/charts/communities.js';
export { HeliosHistogram } from './components/charts/HeliosHistogram.js';
export { HeliosProfileChart } from './components/charts/HeliosProfileChart.js';
export { HeliosCommunityChart } from './components/charts/HeliosCommunityChart.js';
export { HeliosStatList } from './components/charts/HeliosStatList.js';
export { simpleTable } from './components/charts/simpleTable.js';
export { simpleTableStyles } from './components/charts/simpleTable.styles.js';
export { renderCommunities, renderDimension, renderDistribution } from './components/charts/renderResults.js';
export {
  TABLE_HEAD_HEIGHT, TABLE_MAX_TRACK, TABLE_OVERSCAN, TABLE_ROW_HEIGHT, TableWindow,
} from './components/data/TableWindow.js';
export {
  ATTRIBUTE_SCOPES, FIELD_COLOR_COUNT, attributeTypeLabel, attributeTypeName, describeAttribute, fieldColor, fieldColorIndex,
  isMappable, isNumericType, listAttributes, markField,
} from './components/data/attributes.js';
export { NETWORK_GENERATOR_MODELS, attributeTypeCode, createNetwork, generateNetwork } from './components/data/attributes.js';
export { NETWORK_NAME_ATTRIBUTES, networkNameAttribute, readNetworkName, writeNetworkName } from './components/data/attributes.js';
export { CELL_COMPONENT_LIMIT, categoryLabels, cellReader, floatText, objectText } from './components/data/cellText.js';
export {
  NetworkTableSource, TABLE_ATTRIBUTE_COLUMN_WIDTH, TABLE_DEFAULT_ATTRIBUTES, TABLE_ID_COLUMN_WIDTH, TABLE_ORDER_BLOCK, TABLE_SCAN_BUDGET_MS, TABLE_SCAN_CHUNK,
} from './components/data/NetworkTableSource.js';
export { HeliosDataTable } from './components/data/HeliosDataTable.js';
export { HeliosAttributePicker } from './components/data/HeliosAttributePicker.js';
export { HeliosAttributeList } from './components/data/HeliosAttributeList.js';
export { HeliosRuleBuilder } from './components/data/HeliosRuleBuilder.js';
export { HeliosRuleList } from './components/data/HeliosRuleList.js';
export {
  RULE_CATEGORY_ENTRIES, RULE_QUERY, RULE_STRING_OPERATORS, buildRule, isRuleAttribute, parseCategoryText, regexError, ruleId, ruleKind, ruleState, sameRule,
} from './components/data/rules.js';
export {
  EXTENT_SCAN_BUDGET_MS, EXTENT_SCAN_CHUNK, EXTENT_SLICED_ABOVE, extentLimits, readExtent, scanExtent,
} from './components/data/extent.js';
export { elementIds } from './components/data/elementIds.js';
export { HeliosInspectorGrid, INSPECTOR_SEARCH_THRESHOLD, INSPECTOR_SLICE_THRESHOLD } from './components/data/HeliosInspectorGrid.js';
export { inspectorControlKind, inspectorValueText, inspectorValuesMatch, parseInspectorValue } from './components/data/inspectorValues.js';
export { fieldStyles } from './components/data/field.styles.js';
export {
  DIAGONAL_DIRECTION,
  UP_DIRECTION,
  aimDirection,
  defaultDirection,
  directionAngles,
  directionFromAngles,
  unitVector,
  withComponent,
} from './components/editors/direction.js';
export { createAxisGlobe, createLightGlobe } from './components/editors/globeDrawing.js';
export {
  CURRENT_PALETTE_KEY,
  colorListPalette,
  defaultPaletteKey,
  isDivergingPalette,
  paletteBackground,
  paletteCatalog,
  paletteColorToCss,
  paletteColorToValue,
  paletteEntries,
  paletteEntry,
  paletteKey,
  paletteKeyIn,
  paletteLabel,
  paletteMatches,
  palettesOfKind,
  registerPalettes,
} from './components/editors/palettes.js';
export { HeliosDialog } from './components/windows/HeliosDialog.js';
export { HeliosWindow } from './components/windows/HeliosWindow.js';
export { WindowManager, WINDOW_CASCADE_STEP } from './components/windows/WindowManager.js';
export { HeliosSheet, SHEET_SIZES } from './components/windows/HeliosSheet.js';
export { HeliosPopover, POPOVER_PLACEMENTS } from './components/windows/HeliosPopover.js';
export { HeliosMenu } from './components/windows/HeliosMenu.js';
export { HeliosMenuItem } from './components/windows/HeliosMenuItem.js';
export { HeliosDrawer } from './components/windows/HeliosDrawer.js';
export { HeliosTooltip } from './components/windows/HeliosTooltip.js';
export { HeliosNotice } from './components/windows/HeliosNotice.js';
export { NoticeService } from './components/windows/NoticeService.js';
// Docks and the arrangement
export {
  ArrangementModel, ARRANGEMENT_VERSION, ARRANGEMENT_DOCKS, ROW_HEIGHT_MIN, PANEL_ID_ALIASES, PANEL_TAB_ALIASES,
} from './components/docks/ArrangementModel.js';
export { storeArrangement, ARRANGEMENT_KEY } from './components/docks/arrangementStorage.js';
export { HeliosDockContainer } from './components/docks/HeliosDockContainer.js';
export { HeliosDock } from './components/docks/HeliosDock.js';
export { HeliosDockRow } from './components/docks/HeliosDockRow.js';
export { HeliosDockResizer } from './components/docks/HeliosDockResizer.js';
export { HeliosRowEnds } from './components/docks/HeliosRowEnds.js';
export { HeliosDockGuide } from './components/docks/HeliosDockGuide.js';
export { HeliosDockChoices, DOCK_PLACES } from './components/docks/HeliosDockChoices.js';
export { arrangePanel } from './components/docks/arrangePanel.js';
export { arrangeWorkspace } from './components/docks/arrangeWorkspace.js';
export { BUILTIN_ARRANGEMENTS, registerBuiltinArrangements, resolveArrangement } from './components/docks/arrangements.js';
export { ARRANGEMENT_PLACES, checkArrangementPanels, normalizeArrangementSpec } from './core/arrangementSpec.js';
export { CommandCollection, normalizeCommandSpec } from './core/commands.js';
export { PanelCollection } from './core/panelCollection.js';
export { Shortcuts, parseShortcut, formatShortcut, matchesShortcut, shortcutId, isTypingTarget, isApplePlatform } from './core/shortcuts.js';
export { Capabilities, CAPABILITIES } from './core/capabilities.js';
export { FileService, acceptOf, fileBaseName } from './core/files.js';
export { followReasons, INSTANCE_REASONS } from './core/reasons.js';
export { normalizeToolSpec, orderTools } from './core/toolSpec.js';
export { DockDrag, DOCK_PUSH, DOCK_DRAG_THRESHOLD } from './components/docks/DockDrag.js';
export { PanelPresenter } from './components/docks/PanelPresenter.js';
export { computeInsets, normalizeInsets, sameInsets, watchInsets, INSET_GAP } from './components/docks/insets.js';
export { registerBuiltins, BUILTIN_COMPONENTS, BUILTIN_EDITORS } from './builtins.js';

// The workspace and the object a host holds
export { HeliosWorkspace } from './workspace/HeliosWorkspace.js';
export { BUILTIN_PRESETS, DEFAULT_PRESET, registerBuiltinPresets, resolvePreset } from './workspace/presets.js';
export { BUILTIN_COMMANDS, workspaceCommands } from './workspace/commands.js';
export { HeliosUI } from './workspace/HeliosUI.js';
// Documents: the model of the workspaces a user names, saves and switches
export {
  DocumentController, DOCUMENT_EDIT_EVENTS, DOCUMENT_DRAFTS_KEY, DOCUMENT_DRAFT_DELAY, DOCUMENT_PORTABLE_FORMAT,
} from './workspace/documents/DocumentController.js';
export {
  SNAPSHOT_KINDS, DOCUMENT_CHANGE_REASONS, snapshotInfo, summaryOf, isDocumentCatalog, newDocumentId,
} from './workspace/documents/DocumentCatalog.js';
export { MemoryCatalog } from './workspace/documents/MemoryCatalog.js';
export { SessionCatalog, SESSION_LIST_REASONS } from './workspace/documents/SessionCatalog.js';
export { readStudioWorkspace, STUDIO_WORKSPACE_EXTENSION } from './workspace/documents/studioWorkspace.js';
export { openNewWorkspaceDialog, openGenerateDialog, openImportTablesDialog, TABLE_FILE_ACCEPT } from './workspace/createDialogs.js';
export { createDialogStyles } from './workspace/createDialogs.styles.js';
export { HeliosDocumentList } from './workspace/documents/HeliosDocumentList.js';
export { HeliosDocumentSwitch } from './workspace/documents/HeliosDocumentSwitch.js';
export { openManageDialog } from './workspace/documents/manageDialog.js';
export { orderDocuments, availableExamples, newestSnapshotTime, documentCounts } from './workspace/documents/documentOrder.js';
export { documentIconName } from './workspace/documents/documentGlyph.js';
export { normalizeGenerator } from './core/generatorSpec.js';
export {
  BUILTIN_GENERATORS, GENERATOR_NODE_RANGE, POSITION_ATTRIBUTE, SPIRAL_ANGLE, SPIRAL_SPACING, placeOnSpiral, registerBuiltinGenerators,
} from './components/data/generators/builtinGenerators.js';
export {
  TABLE_SLICE_BUDGET_MS, TABLE_SLICE_THRESHOLD, TableError, parseTable, parseTableSliced, readTable,
} from './components/data/tables/parseTable.js';
export {
  INTERNAL_COLUMN_PREFIX, SAMPLE_EDGES_TEXT, SAMPLE_NODES_TEXT, columnType, resolveEdges, sampleTables, tableNetwork,
} from './components/data/tables/tableNetwork.js';
// The state schemas of the panels 0.12 built: data, kept.
export {
  FILTERS_PANEL_SCHEMA, LABELS_PANEL_SCHEMA, LAYOUT_PANEL_SCHEMA, LEGENDS_PANEL_SCHEMA, MAPPERS_PANEL_SCHEMA,
  SCENE_PANEL_SCHEMA, SELECTION_PANEL_SCHEMA,
} from './compat/panelSchemas.js';

// Kept from 0.12 until 1.0: the deprecated layer (docs/ui/migrating.md). Each logs one notice on first use.
export { PanelFacade } from './compat/PanelFacade.js';
export { deprecate, MIGRATION_URL } from './compat/deprecate.js';
export { UIAttribute } from './compat/UIAttribute.js';
export { TabbedPanel } from './compat/TabbedPanel.js';
export { PanelStack } from './compat/PanelStack.js';
export { LogSliderControls } from './compat/LogSliderControls.js';
export { TwoHandleRange, createTooltipManager } from './compat/controls.js';
export { defineHeliosWebComponents, ensureDefaultStyles } from './compat/setup.js';
export { createPanelSchemaIndicator } from './compat/schema.js';

// Settings
export { MemorySettings, normalizeSettingEntry } from './core/settings/MemorySettings.js';
export { HeliosStatesStore } from './core/settings/HeliosStatesStore.js';
export { resolveControlKind, CONTROL_KINDS } from './core/settings/controllerResolver.js';
export { settingValuesEqual, cloneSettingValue } from './core/settings/equality.js';

// Themes
export {
  defineTheme, resolveTheme, compileTheme, themeNames, hasTheme, themeCss, themeSheetFor,
  ThemeManager, defaultThemeManager, BUILT_IN_THEMES,
} from './theme/Theme.js';
export { DEPRECATED_TOKENS, deprecatedTokensSet } from './theme/Theme.js';
export { SurfaceManager } from './theme/surface.js';
export { TOKENS, REQUIRED_TOKENS, DERIVED_TOKENS, TOKEN_PREFIX, tokenProperty } from './theme/tokens.js';
export { darkTheme } from './theme/dark.js';
export { lightTheme } from './theme/light.js';
export { highContrastTheme } from './theme/highContrast.js';
export { parseColor, relativeLuminance, contrastRatio, resolveTokenValue } from './theme/contrast.js';
