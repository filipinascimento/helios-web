import { setInternal } from '../../core/properties.js';
import { HeliosControl } from '../controls/HeliosControl.js';
import { palettePickerStyles } from './HeliosPalettePicker.styles.js';
import {
  CURRENT_PALETTE_KEY,
  colorListPalette,
  defaultPaletteKey,
  paletteBackground,
  paletteCatalog,
  paletteLabel,
  paletteKeyIn,
  paletteMatches,
  palettesOfKind,
} from './palettes.js';

// Rows are built in batches: a catalogue has hundreds of palettes.
const BATCH = 28;
// The next batch is built when the list is scrolled this close to its end.
const NEAR_END = 80;

/**
 * Chooses one palette or colormap from a searchable list. The value is the
 * palette's key. The list opens in place, below the trigger, and pushes what
 * follows down: it needs no positioning and is never cut by its container.
 *
 * The palettes come from `registry.palettes`, which a host fills once with
 * the engine's colormaps (`registerPalettes(colormaps)`), or from `choices`.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` on a choice
 * @fires helios-toggle - `{ open }` after the list opened or closed
 * @example
 * <helios-setting-row label="Palette">
 *   <helios-palette-picker kind="sequential" value="interpolateViridis"></helios-palette-picker>
 * </helios-setting-row>
 */
export class HeliosPalettePicker extends HeliosControl {
  static tag = 'helios-palette-picker';

  static styles = [palettePickerStyles];

  static properties = {
    /** The key of the chosen palette. Empty: `current` when the workspace's colours are offered, else the default of the kind. */
    value: { type: String, attribute: 'value' },
    /** Which palettes are offered. `sequential` offers every palette that is not a scheme; `categorical` and `any` offer all. */
    kind: { type: String, default: 'any', values: ['any', 'sequential', 'diverging', 'categorical'] },
    /** An explicit list of `PaletteEntry`, instead of the catalogue and `kind`. */
    choices: { type: Array, attribute: false, default: null },
    /** Draws every strip in steps. A categorical picker does so by itself. */
    discrete: { type: Boolean, default: false },
    /** The colours the workspace uses now. Adds the entry "Workspace colors" (key `current`) as the first choice. */
    current: { type: Array, attribute: false, default: null },
    /** Whether the list is shown. */
    open: { type: Boolean, default: false },
  };

  #trigger;
  #strip;
  #name;
  #panel;
  #search;
  #list;
  #empty;
  #choices = [];
  #stale = true;
  #matches = [];
  #active = -1;
  #shown = false;
  #stopPalettes = null;
  #observer = null;

  renderControl() {
    const id = this.uid('palette');
    this.#strip = this.renderStrip(null);
    this.#name = this.el('span', { class: 'helios-palette-picker__name' });
    this.#trigger = this.el('button', {
      class: 'helios-palette-picker__trigger', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': id,
    }, this.#strip, this.#name, this.el('i', { class: 'helios-palette-picker__chevron', 'aria-hidden': 'true' }));
    this.#search = this.el('input', {
      class: 'helios-palette-picker__search', type: 'search', autocomplete: 'off', spellcheck: false,
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': `${id}-list`, 'aria-expanded': 'true',
    });
    this.#list = this.el('div', { class: 'helios-palette-picker__list', id: `${id}-list`, role: 'listbox' });
    this.#empty = this.el('span', { class: 'helios-palette-picker__empty', role: 'status', hidden: true });
    this.#panel = this.el('section', { class: 'helios-palette-picker__panel', id, role: 'dialog', hidden: true }, this.#search, this.#list, this.#empty);
    this.append(this.#trigger, this.#panel);
  }

  connected() {
    this.#watchPalettes();
    // WebKit can blur the search without focusing the button. Keep focus in
    // the picker until click, or focusout closes the list and click reopens it.
    this.listen(this.#trigger, 'mousedown', (event) => {
      if (this.#shown && event.button === 0) event.preventDefault();
    });
    this.listen(this.#trigger, 'click', () => this.#show(!this.#shown, true));
    this.listen(this.#trigger, 'keydown', (event) => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (this.#shown) this.#search.focus();
      else this.#show(true, true);
    });
    this.listen(this.#search, 'input', (event) => {
      event.stopPropagation();
      this.#find();
    });
    this.listen(this.#search, 'change', (event) => event.stopPropagation());
    this.listen(this.#search, 'keydown', (event) => this.#onSearchKey(event));
    this.listen(this, 'keydown', (event) => {
      if (event.key !== 'Escape' || !this.#shown) return;
      // The key closes the list and nothing around it.
      event.stopPropagation();
      event.preventDefault();
      this.#show(false, true);
    });
    // A press with a mouse leaves the focus in the search field.
    this.listen(this.#list, 'pointerdown', (event) => {
      if (event.pointerType === 'mouse') event.preventDefault();
    });
    // A choice is made on the click, so that a swipe over the rows scrolls the list.
    this.listen(this.#list, 'click', (event) => {
      const row = event.target.closest?.('[role="option"]');
      if (row && this.#list.contains(row)) this.#choose(Number(row.dataset.index));
    });
    this.listen(this.#list, 'scroll', () => {
      const list = this.#list;
      if (list.scrollTop + list.clientHeight >= list.scrollHeight - NEAR_END) this.#build(list.children.length + BATCH);
    }, { passive: true });
    this.listen(this, 'focusout', (event) => {
      if (!this.#shown || this.contains(event.relatedTarget)) return;
      // After the focus has landed: a press on a row moves none.
      this.ownerDocument.defaultView.requestAnimationFrame(() => {
        if (this.#shown && !this.matches(':focus-within')) this.#show(false, false);
      });
    });
  }

  disconnected() {
    this.#stopPalettes?.();
    this.#stopPalettes = null;
    this.#observer?.disconnect();
    this.#observer = null;
    if (this.#shown) this.#show(false, false);
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key !== 'registry') return;
    this.#watchPalettes();
    this.#stale = true;
    this.requestUpdate();
  }

  get focusTarget() {
    return this.#trigger ?? this;
  }

  // The trigger and the search field are named here.
  get nameTarget() {
    return null;
  }

  // The tooltip belongs to the trigger: it is not shown over the open list.
  get hintTarget() {
    return this.#trigger ?? this;
  }

  /** The trigger shows the tooltip, so it carries the same text as its description. @returns {HTMLElement | null} */
  get descriptionTarget() {
    return this.#trigger ?? null;
  }

  /** The tooltip: the hint, or the palette's name and family. */
  get hintText() {
    if (this.hint) return this.hint;
    const entry = this.entry;
    return entry?.family ? this.t('palette.tooltip', { name: entry.label, family: entry.family }) : '';
  }

  /** The palettes offered, in order. @returns {import('./palettes.js').PaletteEntry[]} */
  get entries() {
    if (this.#stale) this.#resolve();
    return this.#choices;
  }

  /**
   * The entry of the value; for a value that is not offered, an entry with no colours. A nickname of the
   * engine (`viridis`) finds the palette it names (`interpolateViridis`).
   * @returns {import('./palettes.js').PaletteEntry | null}
   */
  get entry() {
    const key = this.value;
    if (key === undefined || key === null || key === '') return null;
    const found = paletteKeyIn(key, this.entries);
    return (found && this.entries.find((entry) => entry.key === found))
      ?? { key, label: paletteLabel(key), family: '', kind: 'sequential', colors: () => [] };
  }

  /** The trigger button. @returns {HTMLButtonElement} */
  get triggerElement() { return this.#trigger; }

  /** The search field. @returns {HTMLInputElement} */
  get searchElement() { return this.#search; }

  /** The list of rows. @returns {HTMLElement} */
  get listElement() { return this.#list; }

  /** How many palettes match the search. @returns {number} */
  get matchCount() { return this.#matches.length; }

  normalizeValue(value) {
    if (value === undefined || value === null || value === '') {
      if (this.current?.length) return CURRENT_PALETTE_KEY;
      return defaultPaletteKey(this.kind, this.entries) || undefined;
    }
    return String(value);
  }

  /**
   * Draws the strip of a palette. Override for a strip with tick marks.
   * @protected
   * @param {import('./palettes.js').PaletteEntry | null} entry - `null` when the strip is created; `paintStrip` fills it.
   * @returns {HTMLElement}
   */
  renderStrip(entry) {
    const strip = this.el('i', { class: 'helios-palette-picker__strip', 'aria-hidden': 'true' });
    if (entry) this.paintStrip(strip, entry);
    return strip;
  }

  /**
   * Fills a strip with the colours of an entry.
   * @protected
   * @param {HTMLElement} strip
   * @param {import('./palettes.js').PaletteEntry | null} entry
   */
  paintStrip(strip, entry) {
    const steps = this.discrete || this.kind === 'categorical' || entry?.kind === 'categorical';
    strip.style.background = paletteBackground(entry?.colors() ?? [], steps);
  }

  /**
   * Draws one row of the list. Override for a row with more in it.
   * @protected
   * @param {import('./palettes.js').PaletteEntry} entry
   * @param {number} index - Its place among the matches.
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderItem(entry, index) {
    return this.el('div', { class: 'helios-palette-picker__item' },
      this.renderStrip(entry),
      this.el('span', { class: 'helios-palette-picker__item-name', text: entry.label }),
      this.el('small', { class: 'helios-palette-picker__family', text: entry.family ?? '' }));
  }

  /**
   * Whether an entry matches the words of a search. Override to replace the rule.
   * @protected
   * @param {import('./palettes.js').PaletteEntry} entry
   * @param {string[]} words - In lower case.
   * @returns {boolean}
   */
  matchesSearch(entry, words) {
    return paletteMatches(entry, words);
  }

  updateControl(changed) {
    if (changed.has('choices') || changed.has('kind') || changed.has('current')) this.#stale = true;
    const resolved = this.#stale;
    const entries = this.entries;
    const empty = this.value === undefined || this.value === null || this.value === '';
    if (empty && entries.length) setInternal(this, 'value', this.normalizeValue(undefined));
    else if (!empty && entries.length) {
      // A nickname of the engine is held as the key of the palette it names. Nothing is committed: the
      // configuration that named it is rewritten only when the person chooses a palette.
      const found = paletteKeyIn(this.value, entries);
      if (found && found !== this.value) setInternal(this, 'value', found);
    }

    const entry = this.entry;
    const blocked = this.blocked;
    this.paintStrip(this.#strip, entry);
    const name = entry?.label ?? '';
    if (this.#name.textContent !== name) this.#name.textContent = name;
    const own = this.label && this.label !== this.t('palette.label') ? this.label : '';
    this.#trigger.setAttribute('aria-label', own
      ? this.t('palette.chooseFor', { label: own, name })
      : this.t('palette.chooseNamed', { name }));
    this.#trigger.disabled = blocked;
    this.#search.disabled = blocked;
    this.#panel.setAttribute('aria-label', this.t('palette.choose'));
    this.#search.placeholder = this.t('palette.find');
    this.#search.setAttribute('aria-label', this.t('palette.find'));
    this.#list.setAttribute('aria-label', this.t('palette.list'));
    this.#empty.textContent = this.t('palette.empty');

    const open = this.open && !blocked;
    if (open !== this.#shown) this.#show(open, false);
    else if (this.#shown && (resolved || changed.has('value') || changed.has('discrete'))) this.#find();
  }

  #watchPalettes() {
    this.#stopPalettes?.();
    this.#stopPalettes = this.context('registry')?.palettes?.subscribe(() => {
      this.#stale = true;
      this.requestUpdate();
    }) ?? null;
  }

  #resolve() {
    this.#stale = false;
    const base = Array.isArray(this.choices)
      ? this.choices
      : palettesOfKind(paletteCatalog(this.context('registry')), this.kind);
    const current = this.current?.length
      ? [colorListPalette(CURRENT_PALETTE_KEY, this.t('palette.current'), this.current)]
      : [];
    this.#choices = [...current, ...base.filter((entry) => entry && (!current.length || entry.key !== CURRENT_PALETTE_KEY))];
  }

  // Opens or closes the list.
  #show(open, moveFocus) {
    if (open && (this.blocked || !this.isConnected)) return;
    const changed = open !== this.#shown;
    // Measured while the list is still closed: where the trigger stands in its row.
    if (open && changed) this.#fit(true);
    this.#shown = open;
    this.#panel.hidden = !open;
    this.#trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      this.#search.value = '';
      this.#watchSize();
      this.#find();
      if (moveFocus) this.#search.focus({ preventScroll: true });
    } else {
      this.#observer?.disconnect();
      this.#observer = null;
      this.style.removeProperty('--h-palette-top');
      // The rows are not kept while the list is closed.
      this.#list.replaceChildren();
      this.#matches = [];
      this.#active = -1;
      this.#search.removeAttribute('aria-activedescendant');
      if (moveFocus) this.#trigger.focus({ preventScroll: true });
    }
    if (this.open !== open) setInternal(this, 'open', open);
    if (changed && this.isConnected) this.emit('helios-toggle', { open });
  }

  // In a settings row the open list takes the width of the row, below the
  // label, and the trigger stays where the row centred it.
  #fit(opening = false) {
    const row = this.closest('.helios-setting-row');
    const style = this.#panel.style;
    if (!row) {
      style.removeProperty('--h-palette-shift');
      style.removeProperty('--h-palette-width');
      return;
    }
    const outer = row.getBoundingClientRect();
    const own = this.getBoundingClientRect();
    const rtl = this.ownerDocument.defaultView.getComputedStyle(this).direction === 'rtl';
    const shift = rtl ? outer.right - own.right : own.left - outer.left;
    style.setProperty('--h-palette-shift', `${-shift}px`);
    style.setProperty('--h-palette-width', `${outer.width}px`);
    // A stacked label stays above the picker. Only compensate for vertical
    // centering when the label and the picker share a line.
    if (opening) this.style.setProperty('--h-palette-top', `${shift > 0 ? Math.max(0, own.top - outer.top) : 0}px`);
  }

  #watchSize() {
    const row = this.closest('.helios-setting-row');
    const Observer = this.ownerDocument.defaultView.ResizeObserver;
    if (!row || !Observer) return;
    this.#observer?.disconnect();
    this.#observer = new Observer(() => {
      if (this.#shown) this.#fit();
    });
    this.#observer.observe(row);
  }

  // Lists the palettes that match the search, the chosen one first.
  #find() {
    const words = this.#search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = this.entries.filter((entry) => this.matchesSearch(entry, words));
    const chosen = filtered.find((entry) => entry.key === this.value);
    // The current colours stay within reach in a long list.
    this.#matches = chosen ? [chosen, ...filtered.filter((entry) => entry !== chosen)] : filtered;
    this.#list.replaceChildren();
    this.#list.scrollTop = 0;
    this.#active = -1;
    this.#build(BATCH);
    this.#empty.hidden = this.#matches.length > 0;
    this.#activate(0);
  }

  // Builds rows up to an index.
  #build(end) {
    const list = this.#list;
    const from = list.children.length;
    const to = Math.min(end, this.#matches.length);
    if (to <= from) return;
    const size = String(this.#matches.length);
    const rows = [];
    for (let index = from; index < to; index += 1) {
      const entry = this.#matches[index];
      const row = this.renderItem(entry, index);
      row.id = `${list.id}-${index}`;
      row.dataset.index = String(index);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(entry.key === this.value));
      row.setAttribute('aria-posinset', String(index + 1));
      row.setAttribute('aria-setsize', size);
      rows.push(row);
    }
    list.append(...rows);
  }

  // Makes one row the active one and brings it into view.
  #activate(index) {
    const list = this.#list;
    list.children[this.#active]?.removeAttribute('data-active');
    if (!this.#matches.length) {
      this.#active = -1;
      this.#search.removeAttribute('aria-activedescendant');
      return;
    }
    this.#active = Math.max(0, Math.min(this.#matches.length - 1, index));
    if (this.#active >= list.children.length) this.#build(this.#active + BATCH);
    const row = list.children[this.#active];
    row.setAttribute('data-active', '');
    this.#search.setAttribute('aria-activedescendant', row.id);
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }

  #onSearchKey(event) {
    switch (event.key) {
      case 'ArrowDown': this.#activate(this.#active + 1); break;
      case 'ArrowUp': this.#activate(this.#active - 1); break;
      case 'Home': this.#activate(0); break;
      case 'End': this.#activate(this.#matches.length - 1); break;
      case 'Enter': this.#choose(this.#active); break;
      default: return;
    }
    event.preventDefault();
  }

  #choose(index) {
    const entry = this.#matches[index];
    if (!entry) return;
    this.#show(false, true);
    this.commit(entry.key);
  }
}
