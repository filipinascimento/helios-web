/**
 * The deprecated indicator of a 0.12 panel schema.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 3;
 * docs/ui/spec/04_settings.md, section 8.
 */
import { createElement } from '../core/HeliosElement.js';
import { HeliosScope } from '../core/HeliosScope.js';
import { HeliosSettingMark } from '../components/settings/HeliosSettingMark.js';
import { normalizePanelSchema, panelSchemaKeys, panelSchemaSectionKeys } from '../components/settings/schema.js';
import { notice } from './notice.js';

/**
 * Creates the mark that shows whether any setting of a panel schema, or of
 * one of its sections, differs from its default, with its reset: a
 * `HeliosSettingMark` whose `keys` are the schema's keys.
 *
 * Returns an element with `destroy()`. With `helios`, the element is a
 * `helios-scope` over that instance that holds the mark (property `mark`);
 * without it, the mark itself, which follows the settings store around it.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-setting-mark>` with
 * `keys` set to `panelSchemaKeys(schema)` or `panelSchemaSectionKeys(schema, id)`.
 * @public
 * @param {object} [options] - Indicator options.
 * @param {object} [options.helios] - The Helios instance whose states are shown.
 * @param {object} [options.schema] - The panel schema.
 * @param {string | null} [options.sectionId] - A section of the schema, instead of the whole.
 * @param {Function | null} [options.attachTooltip] - Not used: the mark names itself.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HTMLElement & { mark: HeliosSettingMark, destroy: () => void }}
 * @example
 * header.append(createPanelSchemaIndicator({ helios, schema: LAYOUT_PANEL_SCHEMA }));
 */
export function createPanelSchemaIndicator({ helios = null, schema, sectionId = null, document: doc = globalThis.document } = {}) {
  notice('createPanelSchemaIndicator()', '<helios-setting-mark keys>');
  const normalized = normalizePanelSchema(schema);
  const keys = sectionId != null ? panelSchemaSectionKeys(schema, sectionId) : panelSchemaKeys(schema);
  const section = sectionId != null ? normalized.sections.find((entry) => entry.id === String(sectionId).trim()) : null;
  const mark = createElement(doc, HeliosSettingMark, { keys, name: section?.title ?? normalized.title });
  const element = helios ? createElement(doc, HeliosScope, { helios }, [mark]) : mark;
  element.mark = mark;
  element.destroy = () => element.remove();
  return element;
}
