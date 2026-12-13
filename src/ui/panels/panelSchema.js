// A 0.12 path, kept until 1.0 as a re-export (docs/ui/spec/14_compatibility.md, sections 3 and 9).
// The schema helpers live with the settings components.
export {
  humanizeControlLabel,
  normalizePanelSchema,
  panelSchemaKeys,
  panelSchemaSectionKeys,
  panelSchemaSectionStatus,
  panelSchemaStatus,
  resolvePanelItemLabel,
} from '../components/settings/schema.js';

// Deprecated: a HeliosSettingMark over the schema's keys.
export { createPanelSchemaIndicator } from '../compat/schema.js';

// The schemas live with the rest of the 0.12 data.
export {
  FILTERS_PANEL_SCHEMA,
  LABELS_PANEL_SCHEMA,
  LAYOUT_PANEL_SCHEMA,
  LEGENDS_PANEL_SCHEMA,
  MAPPERS_PANEL_SCHEMA,
  SCENE_PANEL_SCHEMA,
  SELECTION_PANEL_SCHEMA,
} from '../compat/panelSchemas.js';
