/**
 * `HeliosStatList`: a few named numbers in a wrapping line.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.6.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { statListStyles } from './HeliosStatList.styles.js';
import { formatNumber } from './numbers.js';

/**
 * @typedef {object} StatItem
 * @property {string} name - What the value is: "Nodes", "Mean".
 * @property {unknown} value - A number (shown with four significant digits; not finite shows "—") or a text.
 * @property {() => void} [action] - Makes the value a button that calls this: "Browse 77 nodes".
 * @property {string} [label] - The name of the button, for an item with an action. Default: "{name}: {value}".
 */

// An item as given, as a pair or an object, in one shape.
function itemOf(entry) {
  if (Array.isArray(entry)) return { name: entry[0], value: entry[1], action: null, label: '' };
  return { name: entry?.name, value: entry?.value, action: typeof entry?.action === 'function' ? entry.action : null, label: entry?.label ?? '' };
}

/**
 * A few named numbers in a wrapping line, such as the summary of an analysis
 * result beside its chart: a description list with one group per pair, the
 * name in muted text over the value in tabular figures.
 *
 * An item with an `action` shows its value as a button that calls it; the
 * network summary uses it to open the table of nodes.
 *
 * A new `items` list patches the groups in place. It fires no event of its
 * own: an item's `action` is called when its button is pressed.
 *
 * @public
 * @example
 * const stats = document.createElement('helios-stat-list');
 * stats.items = [['Nodes', 77], ['Mean', 4.59], { name: 'Edges', value: 254, action: () => openEdges() }];
 */
export class HeliosStatList extends HeliosElement {
  static tag = 'helios-stat-list';

  static styles = [statListStyles];

  static properties = {
    /** `[name, value][]`, or `{ name, value, action?, label? }[]`. Assign a new array to redraw. */
    items: { type: Object, attribute: false, default: null },
  };

  #list = null;
  #items = [];

  render() {
    this.#list = this.el('dl', { class: 'helios-stat-list__list' });
    this.append(this.#list);
  }

  connected() {
    this.listen(this.#list, 'click', (event) => this.#press(event));
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings' && this.isConnected) this.requestUpdate();
  }

  update() {
    const items = Array.isArray(this.items) ? this.items.map(itemOf) : [];
    this.#items = items;
    const list = this.#list;
    while (list.children.length > items.length) list.lastElementChild.remove();
    while (list.children.length < items.length) {
      list.append(this.el('div', { class: 'helios-stat-list__item' },
        this.el('dt', { class: 'helios-stat-list__name' }),
        this.el('dd', { class: 'helios-stat-list__value' })));
    }
    items.forEach((item, index) => {
      const [name, value] = list.children[index].children;
      const text = typeof item.value === 'number' ? formatNumber(item.value, { missing: this.t('value.missing') }) : String(item.value ?? this.t('value.missing'));
      name.textContent = String(item.name ?? '');
      let button = value.firstElementChild;
      if (item.action) {
        if (!button) {
          button = this.el('button', { class: 'helios-stat-list__action', type: 'button', dataset: { index: String(index) } });
          value.replaceChildren(button);
        }
        button.dataset.index = String(index);
        button.textContent = text;
        button.setAttribute('aria-label', item.label || this.t('chart.stat.action', { name: String(item.name ?? ''), value: text }));
      } else {
        if (button) button.remove();
        value.textContent = text;
      }
    });
  }

  #press(event) {
    const button = event.target?.closest?.('.helios-stat-list__action');
    if (!button || !this.#list.contains(button)) return;
    const index = Number(button.dataset.index);
    const item = this.#items[index];
    item?.action?.();
  }
}
