/**
 * The gallery manifest: one entry per component of the library. The gallery
 * page and the test fixture both read it, so they cannot drift apart.
 *
 * An entry has `id`, `title`, `component`, optional `width` (pixels, for a
 * control that fills its container), optional `settings` (entries of the
 * demo store) and `states`. A state may say `warns` (it logs a warning on
 * purpose) and `blank` (it draws nothing on purpose). A control also has `contract`: how the shared
 * control checks build it, find it and change it with the keyboard.
 */
import buttonEntry from './button.js';
import iconButtonEntry from './icon-button.js';
import switchEntry from './switch.js';
import modeSwitchEntry from './mode-switch.js';
import segmentedEntry from './segmented.js';
import selectEntry from './select.js';
import sliderEntry from './slider.js';
import numberFieldEntry from './number-field.js';
import valueControlEntry from './value-control.js';
import intervalEntry from './interval.js';
import textFieldEntry from './text-field.js';
import searchFieldEntry from './search-field.js';
import colorFieldEntry from './color-field.js';
import checkListEntry from './check-list.js';
import vectorFieldEntry from './vector-field.js';
import settingMarkEntry from './setting-mark.js';
import settingRowEntry from './setting-row.js';
import settingEntry from './setting.js';
import settingGroupEntry from './setting-group.js';
import disclosureEntry from './disclosure.js';
import settingNoteEntry from './setting-note.js';
import settingsViewEntry from './settings-view.js';
import palettePickerEntry from './palette-picker.js';
import directionGlobeEntry from './direction-globe.js';
import traceEntry from './trace.js';
import histogramEntry from './histogram.js';
import profileChartEntry from './profile-chart.js';
import communityChartEntry from './community-chart.js';
import statListEntry from './stat-list.js';
import layoutMonitorEntry from './layout-monitor.js';
import assignmentTableEntry from './assignment-table.js';
import channelEditorEntry from './channel-editor.js';
import mappingBoardEntry from './mapping-board.js';
import dataTableEntry from './data-table.js';
import inspectorGridEntry from './inspector-grid.js';
import attributePickerEntry from './attribute-picker.js';
import attributeListEntry from './attribute-list.js';
import ruleBuilderEntry from './rule-builder.js';
import ruleListEntry from './rule-list.js';
import dialogEntry from './dialog.js';
import scrollAreaEntry from './scroll-area.js';
import tabBarEntry from './tab-bar.js';
import toolbarEntry from './toolbar.js';
import canvasToolbarEntry from './canvas-toolbar.js';
import statusBarEntry from './status-bar.js';
import navigationRailEntry from './navigation-rail.js';
import columnsEntry from './columns.js';
import panelHeaderEntry from './panel-header.js';
import panelEntry from './panel.js';
import windowEntry from './window.js';
import sheetEntry from './sheet.js';
import dockEntry from './dock.js';
import dockRowEntry from './dock-row.js';
import dockGuideEntry from './dock-guide.js';
import dockChoicesEntry from './dock-choices.js';
import popoverEntry from './popover.js';
import menuEntry from './menu.js';
import menuItemEntry from './menu-item.js';
import drawerEntry from './drawer.js';
import documentListEntry from './document-list.js';
import documentSwitchEntry from './document-switch.js';
import tooltipEntry from './tooltip.js';
import noticeEntry from './notice.js';

export const entries = [
  buttonEntry,
  iconButtonEntry,
  switchEntry,
  modeSwitchEntry,
  segmentedEntry,
  selectEntry,
  sliderEntry,
  numberFieldEntry,
  valueControlEntry,
  intervalEntry,
  textFieldEntry,
  searchFieldEntry,
  colorFieldEntry,
  checkListEntry,
  vectorFieldEntry,
  settingMarkEntry,
  settingRowEntry,
  settingEntry,
  settingGroupEntry,
  disclosureEntry,
  settingNoteEntry,
  settingsViewEntry,
  palettePickerEntry,
  directionGlobeEntry,
  traceEntry,
  histogramEntry,
  profileChartEntry,
  communityChartEntry,
  statListEntry,
  layoutMonitorEntry,
  assignmentTableEntry,
  channelEditorEntry,
  mappingBoardEntry,
  dataTableEntry,
  inspectorGridEntry,
  attributePickerEntry,
  attributeListEntry,
  ruleBuilderEntry,
  ruleListEntry,
  dialogEntry,
  scrollAreaEntry,
  tabBarEntry,
  toolbarEntry,
  canvasToolbarEntry,
  statusBarEntry,
  navigationRailEntry,
  columnsEntry,
  panelHeaderEntry,
  panelEntry,
  windowEntry,
  sheetEntry,
  dockEntry,
  dockRowEntry,
  dockGuideEntry,
  dockChoicesEntry,
  popoverEntry,
  menuEntry,
  menuItemEntry,
  drawerEntry,
  documentListEntry,
  documentSwitchEntry,
  tooltipEntry,
  noticeEntry,
];

export const entryById = new Map(entries.map((entry) => [entry.id, entry]));
