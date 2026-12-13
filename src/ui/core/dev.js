/**
 * Whether this is a development build. Checks that cost time, and warnings
 * about how a component is used, run only then.
 */
export const DEV = Boolean(import.meta.env?.DEV);

const warned = new Set();

/**
 * Logs a warning once per key.
 * @param {string} key
 * @param {string} message
 */
export function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}
