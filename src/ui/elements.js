/**
 * The element classes of the library, in the order they are defined.
 */
import { HeliosScope } from './core/HeliosScope.js';
import { HeliosButton } from './components/controls/HeliosButton.js';
import { HeliosIconButton } from './components/controls/HeliosIconButton.js';
import { HeliosSwitch } from './components/controls/HeliosSwitch.js';
import { HeliosModeSwitch } from './components/controls/HeliosModeSwitch.js';
import { HeliosSegmented } from './components/controls/HeliosSegmented.js';
import { HeliosSelect } from './components/controls/HeliosSelect.js';
import { HeliosSlider } from './components/controls/HeliosSlider.js';
import { HeliosNumberField } from './components/controls/HeliosNumberField.js';
import { HeliosValueControl } from './components/controls/HeliosValueControl.js';
import { HeliosInterval } from './components/controls/HeliosInterval.js';
import { HeliosTextField } from './components/controls/HeliosTextField.js';
import { HeliosSearchField } from './components/controls/HeliosSearchField.js';
import { HeliosColorField } from './components/controls/HeliosColorField.js';
import { HeliosCheckList } from './components/controls/HeliosCheckList.js';
import { HeliosVectorField } from './components/controls/HeliosVectorField.js';
import { HeliosSettingMark } from './components/settings/HeliosSettingMark.js';
import { HeliosSettingRow } from './components/settings/HeliosSettingRow.js';
import { HeliosSetting } from './components/settings/HeliosSetting.js';
import { HeliosSettingGroup } from './components/settings/HeliosSettingGroup.js';
import { HeliosDisclosure } from './components/settings/HeliosDisclosure.js';
import { HeliosSettingNote } from './components/settings/HeliosSettingNote.js';
import { HeliosSettingsView } from './components/settings/HeliosSettingsView.js';
import { HeliosDirectionGlobe } from './components/editors/HeliosDirectionGlobe.js';
import { HeliosPalettePicker } from './components/editors/HeliosPalettePicker.js';
import { HeliosDialog } from './components/windows/HeliosDialog.js';
import { HeliosScrollArea } from './components/surfaces/HeliosScrollArea.js';
import { HeliosColumns } from './components/surfaces/HeliosColumns.js';
import { HeliosPanel } from './components/surfaces/HeliosPanel.js';
import { HeliosWindow } from './components/windows/HeliosWindow.js';
import { HeliosSheet } from './components/windows/HeliosSheet.js';
import { HeliosPopover } from './components/windows/HeliosPopover.js';
import { HeliosMenuItem } from './components/windows/HeliosMenuItem.js';
import { HeliosMenu } from './components/windows/HeliosMenu.js';
import { HeliosDrawer } from './components/windows/HeliosDrawer.js';
import { HeliosTooltip } from './components/windows/HeliosTooltip.js';
import { HeliosNotice } from './components/windows/HeliosNotice.js';
import { HeliosDock } from './components/docks/HeliosDock.js';
import { HeliosDockRow } from './components/docks/HeliosDockRow.js';
import { HeliosDockResizer } from './components/docks/HeliosDockResizer.js';
import { HeliosRowEnds } from './components/docks/HeliosRowEnds.js';
import { HeliosDockGuide } from './components/docks/HeliosDockGuide.js';
import { HeliosDockChoices } from './components/docks/HeliosDockChoices.js';
import { HeliosWorkspace } from './workspace/HeliosWorkspace.js';
import { HeliosPanelHeader } from './components/surfaces/HeliosPanelHeader.js';
import { HeliosTabBar } from './components/bars/HeliosTabBar.js';
import { HeliosToolbar } from './components/bars/HeliosToolbar.js';
import { HeliosCanvasToolbar } from './components/bars/HeliosCanvasToolbar.js';
import { HeliosStatusBar } from './components/bars/HeliosStatusBar.js';
import { HeliosNavigationRail } from './components/bars/HeliosNavigationRail.js';
import { HeliosSceneView } from './views/HeliosSceneView.js';
import { HeliosLayoutView } from './views/HeliosLayoutView.js';
import { HeliosMappingView } from './views/HeliosMappingView.js';
import { HeliosDataView } from './views/HeliosDataView.js';
import { HeliosInspectView } from './views/HeliosInspectView.js';
import { HeliosAnalyzeView } from './views/HeliosAnalyzeView.js';
import { HeliosExportView } from './views/HeliosExportView.js';
import { HeliosWorkspaceView } from './views/HeliosWorkspaceView.js';
import { HeliosDocumentList } from './workspace/documents/HeliosDocumentList.js';
import { HeliosDocumentSwitch } from './workspace/documents/HeliosDocumentSwitch.js';
import { HeliosTrace } from './components/charts/HeliosTrace.js';
import { HeliosHistogram } from './components/charts/HeliosHistogram.js';
import { HeliosProfileChart } from './components/charts/HeliosProfileChart.js';
import { HeliosCommunityChart } from './components/charts/HeliosCommunityChart.js';
import { HeliosStatList } from './components/charts/HeliosStatList.js';
import { HeliosLayoutMonitor } from './components/editors/HeliosLayoutMonitor.js';
import { HeliosChannelEditor } from './components/editors/HeliosChannelEditor.js';
import { HeliosAssignmentTable } from './components/editors/HeliosAssignmentTable.js';
import { HeliosMappingBoard } from './components/editors/HeliosMappingBoard.js';
import { HeliosDataTable } from './components/data/HeliosDataTable.js';
import { HeliosInspectorGrid } from './components/data/HeliosInspectorGrid.js';
import { HeliosAttributePicker } from './components/data/HeliosAttributePicker.js';
import { HeliosAttributeList } from './components/data/HeliosAttributeList.js';
import { HeliosRuleBuilder } from './components/data/HeliosRuleBuilder.js';
import { HeliosRuleList } from './components/data/HeliosRuleList.js';

/** Every concrete element class of the library. */
export const HELIOS_UI_ELEMENTS = Object.freeze([
  HeliosScope,
  // Before what it may hold: a workspace provides before its content asks.
  HeliosWorkspace,
  HeliosButton,
  HeliosIconButton,
  HeliosSwitch,
  HeliosModeSwitch,
  HeliosSegmented,
  HeliosSelect,
  HeliosSlider,
  HeliosNumberField,
  HeliosValueControl,
  HeliosInterval,
  HeliosTextField,
  HeliosSearchField,
  HeliosColorField,
  HeliosCheckList,
  HeliosVectorField,
  HeliosSettingMark,
  HeliosSettingRow,
  HeliosSetting,
  HeliosSettingGroup,
  HeliosDisclosure,
  HeliosSettingNote,
  HeliosSettingsView,
  HeliosPalettePicker,
  HeliosDirectionGlobe,
  HeliosDialog,
  HeliosScrollArea,
  HeliosColumns,
  HeliosTabBar,
  HeliosToolbar,
  HeliosCanvasToolbar,
  HeliosStatusBar,
  HeliosNavigationRail,
  HeliosPanelHeader,
  HeliosPanel,
  // After the panel: a window finds the panel among its children when it is defined.
  HeliosWindow,
  HeliosSheet,
  // After the panel too: a dock finds the panels among its children.
  HeliosDock,
  HeliosDockRow,
  HeliosDockResizer,
  HeliosRowEnds,
  HeliosDockGuide,
  HeliosDockChoices,
  HeliosPopover,
  HeliosMenuItem,
  HeliosMenu,
  HeliosDrawer,
  HeliosTooltip,
  HeliosNotice,
  HeliosTrace,
  HeliosHistogram,
  HeliosProfileChart,
  HeliosCommunityChart,
  HeliosStatList,
  HeliosLayoutMonitor,
  HeliosAssignmentTable,
  HeliosChannelEditor,
  HeliosMappingBoard,
  // Data
  HeliosDataTable,
  HeliosInspectorGrid,
  HeliosAttributePicker,
  HeliosAttributeList,
  HeliosRuleBuilder,
  HeliosRuleList,
  // The built-in views
  HeliosLayoutView,
  HeliosMappingView,
  HeliosSceneView,
  HeliosDataView,
  HeliosInspectView,
  HeliosAnalyzeView,
  HeliosExportView,
  HeliosWorkspaceView,
  HeliosDocumentList,
  HeliosDocumentSwitch,
]);
