/**
 * Isolation: the one shadow root a `HeliosUI` made with `isolate: true` puts
 * its whole workspace in, so that the page's style sheets do not reach the
 * interface and the interface's sheets do not reach the page.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 1 (the
 * option `isolate`), and docs/ui/spec/plan.md, decision D1.
 */
import { adoptSheets, css } from './styles.js';

/** The class of the element that holds the shadow root of an isolated interface. */
export const ISOLATION_HOST_CLASS = 'helios-ui-isolate';

/**
 * The box of the isolation host: the box the workspace has when it is not
 * isolated (it fills the element it is mounted in and takes no presses
 * itself). Adopted into the document, as a sheet with one class, so that a
 * page rule can still place the host.
 */
export const isolationHostStyles = css`
  .helios-ui-isolate {
    display: block;
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 0;
    border: 0;
    box-sizing: border-box;
    pointer-events: none;
  }
`;

/**
 * Makes the element an isolated interface stands in: a plain `<div>` with the
 * class `helios-ui-isolate` and an open shadow root, and adopts the sheet of
 * its box into the document (once per document).
 * @param {Document} doc - The document the host is made in.
 * @returns {HTMLElement & { shadowRoot: ShadowRoot }} The host. Its `shadowRoot` takes the workspace.
 */
export function createIsolationHost(doc) {
  const host = doc.createElement('div');
  host.className = ISOLATION_HOST_CLASS;
  host.attachShadow({ mode: 'open' });
  adoptSheets(doc, [isolationHostStyles]);
  return host;
}

/**
 * The element a workspace is mounted in: its parent element; for a workspace
 * that is the child of a shadow root, the host of that root; and for the host
 * of an isolated interface, the element that host stands in. What the
 * shortcuts `'host'` listen to, and what a layout measures as the container.
 * @param {Element} element - A workspace.
 * @returns {Element | null} `null` for an element that is not in a parent.
 */
export function mountParentOf(element) {
  const parent = element?.parentElement ?? element?.parentNode?.host ?? null;
  return parent?.classList?.contains(ISOLATION_HOST_CLASS) ? (parent.parentElement ?? null) : parent;
}
