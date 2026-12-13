/**
 * Opening and saving files for an interface: through the host's hooks when it
 * gave them, otherwise through the browser's file chooser and its downloads.
 *
 * A component reaches the service with `this.context('files')`; a host gives
 * its hooks with the `files` option of `HeliosUI` or the `files` property of
 * `<helios-scope>`.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 9.
 */

// How long the object URL of a download is kept, in milliseconds.
const REVOKE_AFTER = 30000;

/**
 * @typedef {'network' | 'workspace' | 'table' | 'figure'} FilePurpose
 * What a file is for. A host uses it to choose the folder and the words of its own dialog.
 */

/**
 * @typedef {object} FileHooks
 * @property {(request: { accept: string, purpose: FilePurpose }) => (Promise<File | Blob | null> | File | Blob | null)} [open]
 * Asks the user for a file. Gives a `File`, a `Blob` with a `name`, or `null` when the user chose nothing.
 * @property {(blob: Blob, name: string, detail: { purpose: FilePurpose }) => (Promise<void> | void)} [save]
 * Takes a file the interface made, in place of the browser's download.
 */

/**
 * Opens and saves files for one interface.
 *
 * With `open` given by the host the service never creates a file input; with
 * `save` given it never creates a download link.
 *
 * @public
 * @example
 * const files = new FileService({ save: (blob, name) => desktop.write(name, blob) });
 * const file = await files.open({ accept: '.bxnet,.xnet', purpose: 'network' });
 * await files.save(new Blob(['a,b']), 'table.csv', { purpose: 'table' });
 */
export class FileService {
  #document;
  #open = null;
  #save = null;
  #pending = null;

  /**
   * @param {object} [options]
   * @param {FileHooks['open'] | null} [options.open] - The host's way to ask for a file.
   * @param {FileHooks['save'] | null} [options.save] - The host's way to take a file.
   * @param {Document | null} [options.document] - The document the browser's chooser and download belong to. Default: the global one.
   */
  constructor({ open = null, save = null, document = null } = {}) {
    this.#document = document ?? globalThis.document ?? null;
    this.setHooks({ open, save });
  }

  /** Whether the host opens files itself. @returns {boolean} */
  get hostOpens() { return this.#open !== null; }

  /** Whether the host takes saved files itself. @returns {boolean} */
  get hostSaves() { return this.#save !== null; }

  /**
   * Changes the hooks of the host. A hook that is not named stays; `null` removes one.
   * @param {FileHooks} [hooks]
   */
  setHooks(hooks = {}) {
    for (const name of ['open', 'save']) {
      if (!hooks || !(name in hooks) || hooks[name] === undefined) continue;
      const hook = hooks[name];
      if (hook !== null && typeof hook !== 'function') throw new TypeError(`Helios UI: the file hook "${name}" must be a function or null.`);
      if (name === 'open') this.#open = hook;
      else this.#save = hook;
    }
  }

  /**
   * Asks the user for one file.
   * @param {object} [request]
   * @param {string} [request.accept=''] - The file endings to offer, as the `accept` of a file input: `'.bxnet,.xnet'`.
   * @param {FilePurpose} [request.purpose='network'] - What the file is for.
   * @returns {Promise<File | Blob | null>} The file, or `null` when the user chose none. A request that a newer one replaced also gives `null`.
   */
  async open({ accept = '', purpose = 'network' } = {}) {
    if (this.#open) return (await this.#open({ accept, purpose })) ?? null;
    const doc = this.#document;
    if (!doc) throw new Error('Helios UI: there is no document to ask for a file in.');
    // One chooser at a time: the request before this one is over.
    this.#pending?.(null);
    return new Promise((resolve) => {
      const input = doc.createElement('input');
      input.type = 'file';
      if (accept) input.accept = accept;
      const settle = (file) => {
        if (this.#pending === settle) this.#pending = null;
        resolve(file);
      };
      this.#pending = settle;
      input.addEventListener('change', () => settle(input.files?.[0] ?? null), { once: true });
      input.addEventListener('cancel', () => settle(null), { once: true });
      input.click();
    });
  }

  /**
   * Gives a file to the user: to the host when it takes files, else as a download of the browser.
   * @param {Blob} blob - The content.
   * @param {string} name - The file name, with its ending.
   * @param {object} [detail]
   * @param {FilePurpose} [detail.purpose='network'] - What the file is.
   * @returns {Promise<void>} Settles when the host has taken the file, or when the download was started.
   */
  async save(blob, name, { purpose = 'network' } = {}) {
    if (!(blob instanceof Blob)) throw new TypeError('Helios UI: a file to save must be a Blob.');
    const fileName = typeof name === 'string' && name.trim() ? name.trim() : 'download';
    if (this.#save) {
      await this.#save(blob, fileName, { purpose });
      return;
    }
    const doc = this.#document;
    if (!doc) throw new Error('Helios UI: there is no document to download a file in.');
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER);
  }

  /** Ends a request for a file that is still open: it gives `null`. */
  destroy() {
    this.#pending?.(null);
    this.#pending = null;
  }
}

/**
 * The file endings of a list of formats, as the `accept` of a file chooser.
 * @public
 * @param {ReadonlyArray<{ extensions: ReadonlyArray<string> }>} formats - Such as `helios.networkFileFormats()`.
 * @returns {string} `'.bxnet,.zxnet,.xnet,.gml,.gt,.gt.zst'`
 */
export function acceptOf(formats) {
  return [...new Set((formats ?? []).flatMap((format) => format?.extensions ?? []))].join(',');
}

/**
 * A file name without the characters a file system refuses, and without an ending.
 * @public
 * @param {unknown} name - What the user typed, or the name of a document.
 * @param {string} [fallback='network'] - The name when nothing usable is left.
 * @returns {string}
 */
export function fileBaseName(name, fallback = 'network') {
  const text = String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return text || fallback;
}
