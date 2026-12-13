/**
 * The open popovers of one overlay layer: which one is on top, which one a
 * press belongs to, and which one Escape closes.
 *
 * Specification: docs/ui/spec/06_windows_and_overlays.md, sections 6 and 10.
 */

/**
 * @typedef {object} PopoverEntry
 * @property {HTMLElement} element - The popover.
 * @property {() => (Element | null)} anchor - The element it belongs to.
 * @property {() => boolean} light - Whether a press outside and Escape close it.
 * @property {(reason: string) => void} close - Closes it.
 */

/**
 * Keeps the popovers that are open in the order they opened. While there is
 * one, a press outside closes those it does not belong to, focus that moves
 * elsewhere closes them too, and Escape closes the topmost.
 *
 * A popover whose anchor is inside another popover is a child of it: a press
 * in the child is a press in the parent, and closing the parent closes the child.
 *
 * @public
 */
export class PopoverStack {
  #entries = [];
  #stop = null;

  /** How many popovers are open. @returns {number} */
  get count() { return this.#entries.length; }

  /** The topmost popover, or `null`. @returns {HTMLElement | null} */
  get top() { return this.#entries.at(-1)?.element ?? null; }

  /**
   * Adds a popover that opened, on top.
   * @param {PopoverEntry} entry
   * @returns {() => void} Takes it out again, and closes its children with the reason `'parent'`.
   */
  add(entry) {
    this.#entries.push(entry);
    this.#watch(entry.element.ownerDocument);
    return () => {
      const index = this.#entries.indexOf(entry);
      if (index < 0) return;
      this.#entries.splice(index, 1);
      for (const child of this.#entries.slice(index)) {
        if (this.#isChild(child, entry)) child.close('parent');
      }
      if (!this.#entries.length) {
        this.#stop?.();
        this.#stop = null;
      }
    };
  }

  /**
   * Whether a node belongs to a popover: it is inside it, inside its anchor,
   * or inside one of its children.
   * @param {HTMLElement} element - The popover.
   * @param {Node | null} node
   * @returns {boolean}
   */
  owns(element, node) {
    const entry = this.#entries.find((candidate) => candidate.element === element);
    return entry ? this.#owns(entry, node) : false;
  }

  /** Closes every popover, the topmost first. @param {string} [reason='api'] */
  closeAll(reason = 'api') {
    for (const entry of [...this.#entries].reverse()) {
      if (this.#entries.includes(entry)) entry.close(reason);
    }
  }

  /** Closes every popover and removes the listeners. */
  destroy() {
    this.closeAll('removed');
    this.#entries.length = 0;
    this.#stop?.();
    this.#stop = null;
  }

  #isChild(child, parent) {
    const anchor = child.anchor();
    if (!anchor) return false;
    if (parent.element.contains(anchor)) return true;
    // A grandchild: its anchor is in a popover that is itself a child.
    const between = this.#entries.find((entry) => entry !== child && entry !== parent && entry.element.contains(anchor));
    return between ? this.#isChild(between, parent) : false;
  }

  #owns(entry, node) {
    if (!node) return false;
    if (entry.element.contains(node) || entry.anchor()?.contains(node)) return true;
    return this.#entries.some((other) => other !== entry && this.#isChild(other, entry) && other.element.contains(node));
  }

  // Closes, from the top, the light popovers a node does not belong to.
  #closeOutside(node, reason) {
    for (const entry of [...this.#entries].reverse()) {
      if (!this.#entries.includes(entry) || !entry.light()) continue;
      if (!this.#owns(entry, node)) entry.close(reason);
    }
  }

  #watch(doc) {
    if (this.#stop) return;
    const controller = new AbortController();
    const signal = controller.signal;
    // A press anywhere else closes the popover. The press itself goes on to what was pressed.
    doc.addEventListener('pointerdown', (event) => this.#closeOutside(event.composedPath()[0] ?? event.target, 'outside'), { capture: true, signal });
    // Focus that moves elsewhere (Tab, or code) closes it too. The first node of the path is what took focus,
    // also inside a shadow root, where the document sees the event at the root's host.
    doc.addEventListener('focusin', (event) => this.#closeOutside(event.composedPath()[0] ?? event.target, 'focus'), { capture: true, signal });
    // Escape closes the topmost one only. What has focus is asked first: a field
    // that used the key (to leave an edit) keeps the popover open.
    doc.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const entry = [...this.#entries].reverse().find((candidate) => candidate.light());
      if (!entry) return;
      event.preventDefault();
      event.stopPropagation();
      entry.close('escape');
    }, { signal });
    this.#stop = () => controller.abort();
  }
}
