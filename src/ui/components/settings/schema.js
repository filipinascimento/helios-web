/**
 * Settings schemas: the data a settings view is drawn from, and the helpers
 * that read it. The schema shape and these helpers are those of the 0.12
 * `panelSchema.js`, with sections and items extended.
 *
 * Specification: docs/ui/spec/04_settings.md, section 8.
 */

function normalizeKey(key) {
  return String(key ?? '').trim();
}

function normalizeLabel(label) {
  const value = String(label ?? '').trim();
  return value || null;
}

const LABEL_ACRONYMS = Object.freeze({
  ao: 'AO',
  api: 'API',
  gpu: 'GPU',
  id: 'ID',
  ms: 'ms',
  rgb: 'RGB',
  rgba: 'RGBA',
  ssao: 'SSAO',
  ui: 'UI',
  umap: 'UMAP',
  url: 'URL',
  wasm: 'WASM',
  webgl: 'WebGL',
  webgpu: 'WebGPU',
});

/**
 * Convert a state key or control identifier into a display label.
 *
 * @public
 * @param {string} value - State key, control id, or raw label value.
 * @returns {string} Human-readable control label.
 */
export function humanizeControlLabel(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const leaf = raw
    .split('.')
    .map((part) => part.trim())
    .filter((part) => part && !/^\d+$/u.test(part))
    .pop() ?? raw;
  const spaced = leaf
    .replace(/[_-]+/gu, ' ')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2')
    .replace(/\s+/gu, ' ')
    .trim();
  return spaced
    .split(' ')
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (LABEL_ACRONYMS[lower]) return LABEL_ACRONYMS[lower];
      return `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`;
    })
    .join(' ');
}

function itemKey(item) {
  if (typeof item === 'string') {
    const key = normalizeKey(item);
    return key || null;
  }
  if (!item || typeof item !== 'object') return null;
  if (typeof item.key === 'string') {
    const key = normalizeKey(item.key);
    return key || null;
  }
  if (typeof item.keyPrefix === 'string') {
    const key = normalizeKey(item.keyPrefix);
    return key || null;
  }
  return null;
}

function collectItemKeys(item, keys = []) {
  const key = itemKey(item);
  if (key) keys.push(key);
  if (!item || typeof item !== 'object') return keys;
  for (const child of item.items ?? []) collectItemKeys(child, keys);
  return keys;
}

/**
 * Resolve the display label for a panel schema item.
 *
 * @public
 * @param {string|object} item - Panel schema item descriptor.
 * @param {import('../../../index.js').HeliosStateManager|null} [stateManager] - Optional state manager for state entry labels.
 * @returns {string} Display label for the item.
 */
export function resolvePanelItemLabel(item, stateManager = null) {
  const itemLabel = normalizeLabel(typeof item === 'object' && item ? item.label : null);
  if (itemLabel) return itemLabel;
  const key = itemKey(item);
  if (key && typeof stateManager?.entry === 'function') {
    const entryLabel = normalizeLabel(stateManager.entry(key)?.ui?.label);
    if (entryLabel) return entryLabel;
  }
  const fallback = key
    ?? (typeof item === 'object' && item ? (item.id ?? item.type) : item);
  return humanizeControlLabel(fallback);
}

/**
 * Normalize a panel schema into the canonical shape used by Helios UI panels.
 *
 * @public
 * @param {object} [schema] - Partial panel schema.
 * @returns {object} Normalized panel schema.
 */
export function normalizePanelSchema(schema = {}) {
  const sections = Array.isArray(schema.sections) ? schema.sections : [];
  return {
    id: normalizeKey(schema.id),
    title: typeof schema.title === 'string' ? schema.title : normalizeKey(schema.id),
    dock: schema.dock ?? null,
    sections: sections.map((section) => {
      const normalized = {
        id: normalizeKey(section?.id),
        title: typeof section?.title === 'string' ? section.title : normalizeKey(section?.id),
        items: Array.isArray(section?.items) ? section.items.slice() : [],
      };
      // The fields added to a section are kept when given, so a 0.12 schema normalizes as before.
      if (typeof section?.tab === 'string') normalized.tab = section.tab;
      if (section?.detachable != null) normalized.detachable = Boolean(section.detachable);
      if (typeof section?.toggleKey === 'string' && section.toggleKey) normalized.toggleKey = normalizeKey(section.toggleKey);
      return normalized;
    }),
  };
}

/**
 * Return all state keys referenced by a panel schema.
 *
 * @public
 * @param {object} [schema] - Panel schema to inspect.
 * @returns {string[]} Unique state keys referenced by the schema.
 */
export function panelSchemaKeys(schema = {}) {
  const normalized = normalizePanelSchema(schema);
  const keys = [];
  for (const section of normalized.sections) {
    for (const item of section.items) collectItemKeys(item, keys);
  }
  return Array.from(new Set(keys));
}

/**
 * Compute the dirty status for a full panel schema.
 *
 * @public
 * @param {object} [schema] - Panel schema to inspect.
 * @param {import('../../../index.js').HeliosStateManager|null} [stateManager] - State manager that tracks override status.
 * @returns {object} Panel-level and section-level status values.
 */
export function panelSchemaStatus(schema = {}, stateManager = null) {
  const normalized = normalizePanelSchema(schema);
  const sectionStatuses = {};
  let changedSections = 0;
  let partialSections = 0;
  let populatedSections = 0;
  for (const section of normalized.sections) {
    const keys = [];
    for (const item of section.items) collectItemKeys(item, keys);
    if (!keys.length) {
      sectionStatuses[section.id] = 'default';
      continue;
    }
    populatedSections += 1;
    const changed = keys.filter((key) => (stateManager?.status?.(key)?.state ?? 'default') !== 'default').length;
    const state = changed <= 0 ? 'default' : (changed === keys.length ? 'changed' : 'partial');
    sectionStatuses[section.id] = state;
    if (state !== 'default') changedSections += 1;
    if (state === 'partial') partialSections += 1;
  }
  const panelState = changedSections <= 0
    ? 'default'
    : (partialSections <= 0 && changedSections === populatedSections ? 'changed' : 'partial');
  return {
    panel: panelState,
    sections: sectionStatuses,
  };
}

/**
 * Return all state keys referenced by one panel schema section.
 *
 * @public
 * @param {object} [schema] - Panel schema to inspect.
 * @param {string} [sectionId] - Section id to inspect.
 * @returns {string[]} Unique state keys referenced by the section.
 */
export function panelSchemaSectionKeys(schema = {}, sectionId = '') {
  const normalized = normalizePanelSchema(schema);
  const id = normalizeKey(sectionId);
  const section = normalized.sections.find((entry) => entry.id === id);
  if (!section) return [];
  const keys = [];
  for (const item of section.items) collectItemKeys(item, keys);
  return Array.from(new Set(keys));
}

/**
 * Compute the dirty status for one panel schema section.
 *
 * @public
 * @param {object} [schema] - Panel schema to inspect.
 * @param {string} [sectionId] - Section id to inspect.
 * @param {import('../../../index.js').HeliosStateManager|null} [stateManager] - State manager that tracks override status.
 * @returns {string} Section status: `default`, `partial`, or `changed`.
 */
export function panelSchemaSectionStatus(schema = {}, sectionId = '', stateManager = null) {
  const statuses = panelSchemaStatus(schema, stateManager);
  const id = normalizeKey(sectionId);
  return statuses.sections[id] ?? 'default';
}
