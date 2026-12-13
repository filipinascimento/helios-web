/**
 * Strings: resolving a key to text, with parameters and plurals.
 * Specification: docs/ui/spec/01_architecture.md, section 13.
 */
import { STRINGS_EN } from './strings.en.js';

const warned = new Set();
const pluralRules = new Map();

function pluralCategory(count, locale = 'en') {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = typeof Intl !== 'undefined' && Intl.PluralRules ? new Intl.PluralRules(locale) : null;
    pluralRules.set(locale, rules);
  }
  if (!rules) return count === 1 ? 'one' : 'other';
  return rules.select(count);
}

function lookup(catalogue, key) {
  if (catalogue) {
    const value = typeof catalogue.get === 'function' ? catalogue.get(key) : catalogue[key];
    if (typeof value === 'string') return value;
  }
  const builtIn = STRINGS_EN[key];
  return typeof builtIn === 'string' ? builtIn : undefined;
}

/**
 * Fills the `{name}` parameters of a text.
 * @param {string} text
 * @param {Record<string, unknown>} [params]
 * @returns {string}
 */
export function formatString(text, params) {
  if (!params) return text;
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (whole, name) => (name in params ? String(params[name] ?? '') : whole));
}

/**
 * Whether a key has text in a catalogue or in the English one.
 * @param {object | null | undefined} catalogue
 * @param {string} key
 * @returns {boolean}
 */
export function hasString(catalogue, key) {
  return lookup(catalogue, key) !== undefined;
}

/**
 * Returns the text of a string key. A numeric `count` parameter selects the
 * `.one` or `.other` form when the plain key has no text. A missing key
 * returns the key itself and logs one warning per key.
 * @param {object | null | undefined} catalogue - An object with `get(key)`, a plain object, or nothing for the English catalogue.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @returns {string}
 */
export function resolveString(catalogue, key, params) {
  let text = lookup(catalogue, key);
  if (text === undefined && params && typeof params.count === 'number') {
    text = lookup(catalogue, `${key}.${pluralCategory(params.count)}`) ?? lookup(catalogue, `${key}.other`);
  }
  if (text === undefined) {
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`Helios UI: no text for the string key "${key}".`);
    }
    return key;
  }
  return formatString(text, params);
}
