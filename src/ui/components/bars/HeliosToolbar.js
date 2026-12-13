import { DEV, warnOnce } from '../../core/dev.js';
import { hasString } from '../../core/strings.js';
import { frameThrottle } from '../../core/timing.js';
import { normalizeToolSpec, orderTools } from '../../core/toolSpec.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosMenu } from '../windows/HeliosMenu.js';
import { HeliosBar } from './HeliosBar.js';
import { toolbarStyles } from './HeliosToolbar.styles.js';

// What a tool without a watch list is read after: the selection and the layout state.
const DEFAULT_WATCH = Object.freeze(['selection:changed', 'layout:start', 'layout:stop', 'layout:changed']);

// The members of a tool that may be functions of the Helios instance.
const DYNAMIC = Object.freeze(['label', 'icon', 'text', 'hint', 'visible', 'enabled', 'pressed', 'busy']);

const NO_OPTIONS = Object.freeze({});

// Whether a function reads the Helios instance: one that declares no parameter does not.
const takesInstance = (member) => typeof member === 'function' && member.length > 0;

/**
 * A toolbar of tools: the tools of the registry (every one, some groups, or
 * exact ids), or tools given directly as `content`. Each tool is one button.
 *
 * A tool is described by a `ToolSpec` (see `normalizeToolSpec`). The toolbar
 * follows the registry, the capabilities and each tool's `watch` list: a
 * button is added, removed or changed where it stands, and the buttons of
 * tools that did not change keep their elements.
 *
 * @public
 * @fires helios-tool-run - `{ id }` after a tool ran (for a tool that returns a promise: after it settled).
 * @example
 * <helios-toolbar tools="view" label="View" overflow="menu"></helios-toolbar>
 * @example
 * const bar = document.createElement('helios-toolbar');
 * bar.content = [{ id: 'lab.reset', group: 'lab', icon: 'history', label: 'Reset view', run: () => helios.requestFrameNetwork() }];
 */
export class HeliosToolbar extends HeliosBar {
  static tag = 'helios-toolbar';

  static styles = [toolbarStyles];

  static role = 'toolbar';

  static properties = {
    /** Which tool groups to show, in this order: `'view'`, `'edit select'`, or an array. Not set, or a string without a name: every group. An array without a group: no tool. */
    tools: { type: Object, attribute: 'tools', default: null },
    /** Exact tool ids, in this order, in place of groups. */
    toolIds: { type: Array, attribute: false, default: null },
    /** Tools given directly, in place of the registry's: `ToolSpec[]`. */
    content: { type: Array, attribute: false, default: null },
    /** What happens when the tools do not fit: `'wrap'` (further lines), `'none'`, `'scroll'` or `'menu'`. */
    overflow: { type: String, default: 'wrap', values: ['none', 'wrap', 'scroll', 'menu'] },
    /** `'tool'`: buttons of the canvas tool size. `'compact'`: 28 pixels, for a host's header. */
    size: { type: String, default: 'tool', values: ['tool', 'compact'] },
    /** The frame around the buttons: `'none'`, `'auto'` (the material of the scope), `'glass'` or `'solid'`. */
    material: { type: String, default: 'none', values: ['auto', 'glass', 'solid', 'none'] },
    /** Lays the tools out from the end, so that the first one is nearest the end. */
    reverse: { type: Boolean, default: false },
    /** Values the tools of this toolbar read as `context.options`: `{ zoomFactor: 1.5 }`. */
    options: { type: Object, attribute: false, default: null },
  };

  #items = new Map();        // tool id → { spec, element, custom, pressed, running, working, menu, context }
  #given = null;             // the array `content` was, and the specs made from it
  #givenSpecs = null;
  #chosen = new Map();       // the name of an exclusive set → the id of its tool that was pressed last
  #dirty = new Set();        // ids to read at the next frame
  #watching = new Map();     // a watch entry → { stop, ids }
  #stops = [];
  #readSoon = frameThrottle(() => this.#readDirty());

  connected() {
    this.listen(this.trackElement, 'click', (event) => this.#onClick(event));
    this.#follow();
    this.#rebuild();
  }

  disconnected() {
    this.#unfollow();
    this.#readSoon.cancel();
    for (const item of this.#items.values()) item.menu?.dismiss?.('removed');
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (!this.isConnected) return;
    if (['registry', 'capabilities', 'commands', 'helios', 'settings', 'shortcuts', 'layout'].includes(key)) {
      this.#follow();
      this.#rebuild();
    }
  }

  update(changed) {
    this.classList.add('helios-toolbar');
    this.trackElement.classList.add('helios-toolbar__track');
    this.setAttribute('data-size', this.size);
    if (this.material === 'none') {
      this.removeAttribute('data-frame');
      this.removeAttribute('data-material');
    } else {
      this.setAttribute('data-frame', '');
      if (this.material === 'auto') this.removeAttribute('data-material');
      else this.setAttribute('data-material', this.material);
    }
    this.trackElement.toggleAttribute('data-reverse', this.reverse);
    if (this.isConnected && (changed.has('tools') || changed.has('toolIds') || changed.has('content'))) this.#rebuild();
    else if (this.isConnected && changed.has('options')) this.refreshTools();
    super.update(changed);
    if (!this.label) this.setAttribute('aria-label', this.t('toolbar.label'));
  }

  /**
   * The button of a tool.
   * @param {string} id - A tool id.
   * @returns {HTMLElement | null} `null` for a tool that has no button: one that is not shown here, or needs a capability that is missing.
   */
  toolElement(id) {
    return this.#items.get(id)?.element ?? null;
  }

  /** The ids of the tools that have a button, in order. A hidden tool (`visible` gave `false`) is listed. @returns {string[]} */
  get toolList() {
    return [...this.#items.keys()];
  }

  /**
   * Reads the dynamic values of the tools again, now: after something a
   * tool's `watch` list does not name changed.
   * @param {string} [id] - One tool. Default: every tool.
   */
  refreshTools(id) {
    for (const key of id === undefined ? this.#items.keys() : [id]) this.#dirty.add(key);
    this.#readSoon.cancel();
    this.#readDirty();
  }

  // --- what the toolbar follows -------------------------------------------------

  #follow() {
    this.#unfollow();
    const rebuild = () => this.#rebuild();
    const tools = this.context('registry')?.tools ?? null;
    const capabilities = this.context('capabilities') ?? null;
    const commands = this.context('commands') ?? null;
    this.#stops = [
      tools?.subscribe?.(rebuild),
      capabilities?.subscribe?.(rebuild),
      // Whether a command is enabled may have changed.
      commands?.subscribe?.(() => {
        for (const [id, item] of this.#items) if (item.spec.command) this.#dirty.add(id);
        if (this.#dirty.size) this.#readSoon();
      }),
    ].filter((stop) => typeof stop === 'function');
  }

  #unfollow() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    for (const { stop } of this.#watching.values()) stop?.();
    this.#watching.clear();
  }

  // The tools to show: the ones given, or the ones of the registry; only those whose capabilities are there.
  #specs() {
    let specs;
    if (this.content) {
      if (this.#given !== this.content) {
        this.#given = this.content;
        this.#givenSpecs = this.content.map((spec) => normalizeToolSpec(spec));
      }
      specs = this.#givenSpecs;
    } else {
      this.#given = null;
      this.#givenSpecs = null;
      const entries = this.context('registry')?.tools?.entries?.() ?? [];
      const groups = typeof this.tools === 'string' ? this.tools.split(/[\s,]+/).filter(Boolean) : Array.isArray(this.tools) ? this.tools : null;
      // A list without a group is no tool at all. No list, and an attribute without a name, is every group.
      specs = Array.isArray(this.tools) && !this.tools.length ? [] : orderTools(entries, { ids: this.toolIds, groups: groups?.length ? groups : null });
    }
    const capabilities = this.context('capabilities');
    return specs.filter((spec) => !spec.requires?.length || capabilities?.allows?.(spec.requires) === true);
  }

  // Makes the buttons follow the tools: a button per tool, in order. A tool that did not change keeps its element.
  #rebuild() {
    if (!this.isConnected) return;
    const track = this.trackElement;
    const specs = this.#specs();
    const wanted = new Set(specs.map((spec) => spec.id));
    for (const [id, item] of [...this.#items]) {
      if (wanted.has(id)) continue;
      item.menu?.close?.('removed');
      item.element.remove();
      this.#items.delete(id);
      this.#dirty.delete(id);
    }
    let before = track.firstElementChild;
    const more = this.moreElement;
    for (const spec of specs) {
      let item = this.#items.get(spec.id);
      if (item && item.spec !== spec && (item.custom || spec.render)) {
        // A custom item is drawn again by the tool that replaced it.
        item.element.remove();
        item = null;
      }
      if (!item) {
        item = this.#create(spec);
        this.#items.set(spec.id, item);
      } else if (item.spec !== spec) {
        // The button stays; what the tool that was replaced remembered does not.
        item.spec = spec;
        item.context = this.#contextFor(spec.id);
      }
      this.#dirty.add(spec.id);
      const element = item.element;
      element.dataset.group = spec.group;
      while (before && (before === more || before.classList.contains('helios-bar__separator'))) before = before.nextElementSibling;
      if (before !== element) track.insertBefore(element, before);
      else before = before.nextElementSibling;
    }
    // The order of the map is the order of the tools.
    this.#items = new Map(specs.map((spec) => [spec.id, this.#items.get(spec.id)]));
    this.#rewatch();
    this.#readSoon.cancel();
    this.#readDirty(true);
  }

  #create(spec) {
    const item = { spec, element: null, custom: false, pressed: null, running: false, working: 0, menu: null, context: this.#contextFor(spec.id) };
    if (spec.render) {
      const element = spec.render({ helios: this.context('helios') ?? undefined, tool: spec, toolbar: this });
      if (!element || element.nodeType !== 1) throw new TypeError(`Helios UI: render of the tool "${spec.id}" returns an element.`);
      element.setAttribute('data-bar-item', '');
      element.dataset.itemId = spec.id;
      item.element = element;
      item.custom = true;
      return item;
    }
    item.element = this.el(HeliosIconButton, {
      // The name is read before the button is in the page: a button has one from the start.
      label: this.#label(item),
      size: 'tool',
      class: 'helios-toolbar__tool',
      dataset: { barItem: '', itemId: spec.id },
    });
    if (spec.menu) {
      item.element.setAttribute('aria-haspopup', 'menu');
      item.element.expanded = false;
    }
    return item;
  }

  // What the functions of a tool get beside the instance.
  #contextFor(id) {
    const toolbar = this;
    return {
      toolbar,
      state: {},
      t: (key, params) => toolbar.t(key, params),
      refresh: () => {
        toolbar.#dirty.add(id);
        toolbar.#readSoon();
      },
      get settings() { return toolbar.context('settings') ?? null; },
      get commands() { return toolbar.context('commands') ?? null; },
      get options() { return toolbar.options ?? NO_OPTIONS; },
    };
  }

  // --- reading the tools --------------------------------------------------------

  #helios() {
    return this.context('helios') ?? undefined;
  }

  // A dynamic value: the value itself, or what its function gives. A function that fails gives the fallback.
  #value(item, name, fallback) {
    const { spec } = item;
    const member = spec[name];
    if (typeof member !== 'function') return member ?? fallback;
    const helios = this.#helios();
    // Without an instance a function that reads one is not asked.
    if (!helios && takesInstance(member)) return fallback;
    try {
      return member(helios, item.context) ?? fallback;
    } catch (error) {
      warnOnce(`tool-${spec.id}-${name}`, `Helios UI: ${name} of the tool "${spec.id}" threw: ${error?.message ?? error}`);
      return fallback;
    }
  }

  #text(item, name) {
    const value = this.#value(item, name, '');
    return typeof value === 'string' ? value : '';
  }

  // The name of a tool: the text the catalogue has for it (`tool.<id>.label`), or what the tool says.
  #label(item) {
    const key = `tool.${item.spec.id}.label`;
    if (hasString(this.context('strings'), key)) return this.t(key);
    return this.#text(item, 'label') || item.spec.id;
  }

  // The command a press runs: the tool's command where it is registered, and always for a tool that has nothing else.
  #commandOf(spec) {
    if (!spec.command || spec.menu) return null;
    if (!spec.run) return spec.command;
    return this.context('commands')?.has?.(spec.command) === true ? spec.command : null;
  }

  // Whether the tool can be pressed now.
  #enabled(item) {
    const { spec } = item;
    const command = this.#commandOf(spec);
    if (command) return this.context('commands')?.enabled?.(command) === true;
    // Without an instance, a tool whose functions read one is disabled.
    if (!this.#helios() && [spec.run, spec.menu, spec.enabled].some(takesInstance)) return false;
    return this.#value(item, 'enabled', true) !== false;
  }

  #readDirty(all = false) {
    if (!this.isConnected) return;
    const ids = all ? [...this.#items.keys()] : [...this.#dirty];
    this.#dirty.clear();
    let changed = false;
    for (const id of ids) {
      const item = this.#items.get(id);
      if (item && this.#read(item)) changed = true;
    }
    // The tab stop and the lines between groups follow what is shown and enabled.
    if (changed || all) this.refreshItems();
  }

  // Writes what a tool says to its button. Returns whether the button was shown, hidden, enabled or disabled.
  #read(item) {
    const { spec, element } = item;
    const hidden = this.#value(item, 'visible', true) === false;
    let changed = element.hidden !== hidden;
    if (changed) element.hidden = hidden;
    if (item.custom) return changed;
    const label = this.#label(item);
    const text = this.#text(item, 'text');
    const icon = text ? '' : this.#text(item, 'icon');
    if (element.label !== label) element.label = label;
    if (element.text !== text) element.text = text;
    if (element.icon !== icon) element.icon = icon;
    if (text) element.dataset.face = 'text';
    else delete element.dataset.face;
    // The shortcut of the tool's command is part of the tooltip, not of the name.
    const face = spec.command ? (this.context('shortcuts')?.faceOf?.(spec.command) ?? '') : '';
    const more = this.#text(item, 'hint');
    let hint = more && more !== label ? more : '';
    if (face) hint = this.t('tool.hint', { label: hint || label, shortcut: face });
    if (element.hint !== hint) element.hint = hint;
    const disabled = !this.#enabled(item);
    if (element.disabled !== disabled) {
      element.disabled = disabled;
      changed = true;
    }
    let pressed = null;
    if (spec.pressed) pressed = this.#value(item, 'pressed', false) === true;
    else if (spec.exclusive) pressed = this.#chosen.get(spec.exclusive) === spec.id;
    item.pressed = pressed;
    if (element.pressed !== pressed) element.pressed = pressed;
    const busy = item.running || item.working > 0 || this.#value(item, 'busy', false) === true;
    if (element.busy !== busy) element.busy = busy;
    return changed;
  }

  // --- what changes a tool ------------------------------------------------------

  #rewatch() {
    const wanted = new Map();   // entry → ids
    for (const [id, { spec, custom }] of this.#items) {
      if (custom) continue;
      const dynamic = DYNAMIC.some((name) => typeof spec[name] === 'function');
      let entries = spec.watch ?? [];
      if (!spec.watch && dynamic) {
        entries = DEFAULT_WATCH;
        if (DEV) warnOnce(`tool-watch-${id}`, `Helios UI: the tool "${id}" has values that change and no watch list. It is read after every change of the selection and of the layout. Give it watch: [...] with the settings keys and Helios events that change it.`);
      }
      for (const entry of entries) {
        if (!wanted.has(entry)) wanted.set(entry, new Set());
        wanted.get(entry).add(id);
      }
    }
    for (const [entry, watch] of [...this.#watching]) {
      if (wanted.has(entry)) continue;
      watch.stop?.();
      this.#watching.delete(entry);
    }
    const helios = this.#helios();
    const settings = this.context('settings') ?? null;
    for (const [entry, ids] of wanted) {
      const known = this.#watching.get(entry);
      if (known) {
        known.ids = ids;
        continue;
      }
      const watch = { ids, stop: null };
      const fire = () => {
        for (const id of watch.ids) this.#dirty.add(id);
        this.#readSoon();
      };
      // An entry with a colon is an event of the instance; any other is a settings key.
      if (entry.includes(':')) {
        if (typeof helios?.on === 'function') {
          const stop = helios.on(entry, fire);
          watch.stop = typeof stop === 'function' ? stop : () => helios.off?.(entry, fire);
        }
      } else if (typeof settings?.subscribe === 'function') {
        watch.stop = settings.subscribe(entry, fire);
      }
      this.#watching.set(entry, watch);
    }
  }

  // --- pressing a tool ----------------------------------------------------------

  #onClick(event) {
    const element = event.target instanceof Element ? event.target.closest('[data-bar-item]') : null;
    if (!element || !this.trackElement.contains(element)) return;
    const item = this.#items.get(element.dataset.itemId);
    if (!item || item.element !== element || item.custom) return;
    // The button toggled itself; what it shows is what the tool says.
    if (element.pressed !== item.pressed) element.pressed = item.pressed;
    if (item.running) return;
    const { spec } = item;
    if (spec.menu) {
      this.#toggleMenu(item);
      return;
    }
    if (spec.exclusive && !spec.pressed) {
      // The pressed one of a set is the one that was pressed last.
      this.#chosen.set(spec.exclusive, spec.id);
      for (const [id, other] of this.#items) if (other.spec.exclusive === spec.exclusive) this.#dirty.add(id);
    }
    this.#run(item, event);
  }

  #run(item, event) {
    const { spec } = item;
    const done = () => {
      item.running = false;
      // What the tool did may have changed what it shows, and which tool of its set is the pressed one.
      this.#dirty.add(spec.id);
      if (spec.exclusive) {
        for (const [id, other] of this.#items) if (other.spec.exclusive === spec.exclusive) this.#dirty.add(id);
      }
      this.#readSoon();
      this.emit('helios-tool-run', { id: spec.id });
    };
    const command = this.#commandOf(spec);
    let result;
    try {
      // A command is told which toolbar ran it, and the options of that toolbar: the zoom commands read the factor there.
      result = command
        ? this.context('commands')?.run?.(command, { source: this, event, options: item.context.options })
        : spec.run(this.#helios(), event, item.context);
    } catch (error) {
      this.#report(error);
      done();
      return;
    }
    if (typeof result?.then !== 'function') {
      done();
      return;
    }
    item.running = true;
    this.#dirty.add(spec.id);
    this.#readDirty();
    // A command that fails is reported where the commands are; a tool's own function here.
    result.then(done, (error) => {
      if (!command) this.#report(error);
      done();
    });
  }

  #report(error) {
    const notices = this.context('notices');
    if (notices?.report) notices.report(error);
    // eslint-disable-next-line no-console
    else console.error(error);
  }

  #toggleMenu(item) {
    if (item.menu) {
      item.menu.close('trigger');
      return;
    }
    const { spec, element } = item;
    let items;
    try {
      items = this.#menuItems(item);
    } catch (error) {
      this.#report(error);
      return;
    }
    const horizontal = spec.menuOrientation === 'horizontal';
    const along = this.orientation === 'horizontal';
    const menu = HeliosMenu.open(element, items, {
      label: element.label,
      orientation: horizontal ? 'horizontal' : 'vertical',
      // A menu opens away from the bar: below a row, beside a column.
      placement: along ? 'bottom-start' : 'start',
      offset: along ? 4 : 3,
    });
    item.menu = menu;
    menu.addEventListener('helios-close', (event) => {
      if (event.target !== menu || item.menu !== menu) return;
      item.menu = null;
      this.#dirty.add(spec.id);
      this.#readSoon();
    });
  }

  // The items of a tool's menu. What an item runs is the tool's work: the button is busy while it lasts,
  // and an error is reported as one of the tool is.
  #menuItems(item) {
    const wrap = (entry) => {
      if (entry === null || typeof entry !== 'object') return entry;
      const copy = { ...entry };
      if (Array.isArray(entry.items)) copy.items = entry.items.map(wrap);
      if (typeof entry.run === 'function') {
        copy.run = (event) => {
          const settle = () => {
            item.working -= 1;
            this.#dirty.add(item.spec.id);
            this.#readSoon();
          };
          let result;
          try {
            result = entry.run(event);
          } catch (error) {
            this.#report(error);
            return;
          }
          if (typeof result?.then !== 'function') return;
          item.working += 1;
          this.#dirty.add(item.spec.id);
          this.#readSoon();
          result.then(settle, (error) => {
            this.#report(error);
            settle();
          });
        };
      }
      return copy;
    };
    return (item.spec.menu(this.#helios(), item.context) ?? []).map(wrap);
  }

  // An item that does not fit is listed in the "More" menu as its tool says.
  menuItemFor(element) {
    const item = this.#items.get(element.dataset.itemId);
    if (!item || item.custom) return super.menuItemFor(element);
    const { spec } = item;
    const entry = {
      id: spec.id,
      label: element.label,
      disabled: element.disabled === true,
    };
    if (element.icon) entry.icon = element.icon;
    if (item.pressed !== null) {
      entry.type = spec.exclusive ? 'radio' : 'checkbox';
      entry.checked = item.pressed === true;
    }
    if (spec.menu) {
      try {
        entry.items = this.#menuItems(item);
      } catch (error) {
        this.#report(error);
        entry.disabled = true;
      }
    } else {
      entry.run = () => element.click();
    }
    return entry;
  }
}
