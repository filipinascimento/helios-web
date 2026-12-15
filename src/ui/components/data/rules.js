/**
 * The rules of `HeliosRuleBuilder`: which attributes a rule can be built
 * over, and the rule object the selection and the filter behaviors take.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 9.
 *
 * Plain functions with no network and no element: the builder gathers what
 * its controls hold and these functions turn it into a rule.
 */

/** The value of the attribute picker's extra option: a rule written as a query expression. */
export const RULE_QUERY = '$query';

/** The operators of a rule over a String attribute, in the order the builder offers them. */
export const RULE_STRING_OPERATORS = Object.freeze(['contains', 'starts_with', 'ends_with', 'regex']);

/** How the categories of a Category rule are chosen: from a list, or typed as comma-separated text. */
export const RULE_CATEGORY_ENTRIES = Object.freeze(['list', 'text']);

// The type of an attribute (its name) to the kind of rule built over it.
const KINDS = Object.freeze({
  String: 'string',
  Category: 'categorical',
  MultiCategory: 'categorical',
  Float: 'numeric',
  Double: 'numeric',
  Integer: 'numeric',
  UnsignedInteger: 'numeric',
  Boolean: 'numeric',
});

/**
 * @typedef {'string' | 'categorical' | 'numeric' | 'query'} RuleKind
 */

/**
 * @typedef {object} RuleState
 * @property {'node' | 'edge'} scope - Whose attribute the rule reads.
 * @property {RuleKind | null} kind - The kind of rule: from `ruleKind`, or `'query'`.
 * @property {string} [attribute] - The attribute's name. Not used by a query rule.
 * @property {string} [operator] - A string rule's operator, one of `RULE_STRING_OPERATORS`.
 * @property {string} [value] - A string rule's text.
 * @property {'list' | 'text'} [entry] - How a categorical rule's categories are chosen.
 * @property {string[]} [chosen] - The categories checked in the list.
 * @property {string[] | null} [categories] - The categories the attribute has now. With it, `chosen` keeps only those.
 * @property {string} [values] - The categories typed as comma-separated text.
 * @property {[unknown, unknown]} [range] - A numeric rule's least and greatest value.
 * @property {string} [query] - A query rule's expression.
 */

/**
 * The kind of rule built over an attribute.
 *
 * @param {{ type: string, dimension: number } | null} attribute - The attribute, as `listAttributes` describes it.
 * @returns {'string' | 'categorical' | 'numeric' | null} `null` for an attribute no rule is built over: a vector, a big integer, an object.
 */
export function ruleKind(attribute) {
  if (!attribute || attribute.dimension !== 1) return null;
  return KINDS[attribute.type] ?? null;
}

/**
 * Whether the rule builder offers an attribute: dimension 1, and a String,
 * Category, MultiCategory, Float, Double, Integer, UnsignedInteger or Boolean
 * type.
 *
 * @param {{ type: string, dimension: number } | null} attribute - The attribute, as `listAttributes` describes it.
 * @returns {boolean}
 */
export function isRuleAttribute(attribute) {
  return ruleKind(attribute) !== null;
}

/**
 * The id of a rule: `scope + '-' + attribute`, so that a second rule on the
 * same attribute replaces the first; `scope + '-query'` for a query rule.
 *
 * @param {'node' | 'edge'} scope - Whose attribute the rule reads.
 * @param {string} attribute - The attribute's name, or `RULE_QUERY`.
 * @returns {string}
 */
export function ruleId(scope, attribute) {
  return attribute === RULE_QUERY ? `${scope}-query` : `${scope}-${attribute}`;
}

/**
 * Why a text is not a regular expression.
 *
 * @param {string} text - The pattern, as typed.
 * @returns {string | null} The message of the error the pattern raises, or `null` when it compiles.
 */
export function regexError(text) {
  try {
    new RegExp(String(text ?? ''));
    return null;
  } catch (error) {
    return String(error?.message ?? error);
  }
}

/**
 * The categories in a comma-separated text: each trimmed, empty ones and
 * repeats left out, in the order typed.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function parseCategoryText(text) {
  const seen = new Set();
  for (const part of String(text ?? '').split(',')) {
    const value = part.trim();
    if (value) seen.add(value);
  }
  return [...seen];
}

const finite = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value));

/**
 * The rule a builder's state gives, as the selection behavior
 * (`applyNodeSelectionQuery`) and the filter behavior (`replaceRules`) take
 * it:
 *
 * - String: `{ scope, attribute, id, type: 'string', operator, value }`;
 * - Category, MultiCategory: `{ scope, attribute, id, type: 'categorical', values }`, the labels of the categories;
 * - numeric: `{ scope, attribute, id, type: 'numeric', min, max }`;
 * - query: `{ scope, type: 'query', id: scope + '-query', query }`.
 *
 * @param {RuleState} state - What the builder's controls hold.
 * @returns {object | null} The rule, or `null` when it is incomplete: no text, no category, a range that is not two numbers or is inverted, an empty expression, or a regular expression that does not compile.
 */
export function buildRule(state) {
  const { scope, kind } = state ?? {};
  if (scope !== 'node' && scope !== 'edge') return null;
  if (kind === 'query') {
    const query = String(state.query ?? '').trim();
    return query ? { scope, type: 'query', id: ruleId(scope, RULE_QUERY), query } : null;
  }
  const attribute = typeof state.attribute === 'string' ? state.attribute : '';
  if (!attribute || attribute === RULE_QUERY) return null;
  const base = { scope, attribute, id: ruleId(scope, attribute) };
  if (kind === 'string') {
    const operator = RULE_STRING_OPERATORS.includes(state.operator) ? state.operator : RULE_STRING_OPERATORS[0];
    const value = String(state.value ?? '');
    if (!value.trim()) return null;
    if (operator === 'regex' && regexError(value) !== null) return null;
    return { ...base, type: 'string', operator, value };
  }
  if (kind === 'categorical') {
    let values;
    if (state.entry === 'text') {
      values = parseCategoryText(state.values);
    } else {
      const known = Array.isArray(state.categories) ? new Set(state.categories) : null;
      values = [...new Set((Array.isArray(state.chosen) ? state.chosen : []).map(String))].filter((value) => !known || known.has(value));
    }
    return values.length ? { ...base, type: 'categorical', values } : null;
  }
  if (kind === 'numeric') {
    const [min, max] = (Array.isArray(state.range) ? state.range : []).map(finite);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;
    return { ...base, type: 'numeric', min, max };
  }
  return null;
}

/**
 * What a builder's controls hold for a rule: the reverse of `buildRule`, for
 * a rule that came from somewhere else (a filter set from code, a saved
 * session) and is to be shown in a builder.
 *
 * @param {object | null} rule - A rule as `buildRule` gives it.
 * @returns {{ name: string, entries: Record<string, unknown> } | null} The attribute's name (`RULE_QUERY` for a query) and the values of the keys under it (`operator` and `value`; `entry` and `chosen`; `min` and `max`). `null` for what is not a rule.
 */
export function ruleState(rule) {
  if (!rule || typeof rule !== 'object') return null;
  if (rule.type === 'query') return typeof rule.query === 'string' ? { name: RULE_QUERY, entries: { value: rule.query } } : null;
  const name = typeof rule.attribute === 'string' ? rule.attribute : '';
  if (!name || name === RULE_QUERY) return null;
  if (rule.type === 'numeric') return { name, entries: { min: finite(rule.min), max: finite(rule.max) } };
  if (rule.type === 'categorical') return { name, entries: { entry: 'list', chosen: (Array.isArray(rule.values) ? rule.values : []).map(String) } };
  if (rule.type === 'string') {
    const operator = RULE_STRING_OPERATORS.includes(rule.operator) ? rule.operator : RULE_STRING_OPERATORS[0];
    return { name, entries: { operator, value: String(rule.value ?? '') } };
  }
  return null;
}

/**
 * Whether two rules are the same rule.
 *
 * @param {object | null} a
 * @param {object | null} b
 * @returns {boolean}
 */
export function sameRule(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
