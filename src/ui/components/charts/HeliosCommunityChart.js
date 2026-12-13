/**
 * `HeliosCommunityChart`: horizontal bars for the largest groups of a partition.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 10.1 and 10.4.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { communityChartStyles } from './HeliosCommunityChart.styles.js';
import { COMMUNITY_TOP } from './communities.js';

/**
 * Horizontal bars for the largest groups of a partition: one row per group
 * with its name, a bar whose length is its size relative to the largest, and
 * its size as text.
 *
 * It draws a summary made by `summarizeCommunities`. The caption says
 * "Largest communities" when there are more groups than rows, else
 * "Community sizes". The rows are a list, so the sizes are read as text; the
 * bars are decoration.
 *
 * A new `summary` patches the rows in place. It fires no event.
 *
 * @public
 * @example
 * const chart = document.createElement('helios-community-chart');
 * chart.summary = summarizeCommunities(network, 'community', result);
 */
export class HeliosCommunityChart extends HeliosElement {
  static tag = 'helios-community-chart';

  static styles = [communityChartStyles];

  static properties = {
    /** `{ groups, modularity, top: { id, size }[] }`, as `summarizeCommunities` returns it. Assign a new object to redraw. */
    summary: { type: Object, attribute: false, default: null },
    /** The most rows shown. */
    limit: { type: Number, default: COMMUNITY_TOP },
  };

  #caption = null;
  #rows = null;

  render() {
    this.#caption = this.el('figcaption', { class: 'helios-community-chart__caption' });
    this.#rows = this.el('ol', { class: 'helios-community-chart__rows', role: 'list' });
    this.append(this.el('figure', { class: 'helios-community-chart__figure' }, this.#caption, this.#rows));
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings' && this.isConnected) this.requestUpdate();
  }

  update() {
    const summary = this.summary;
    const limit = Math.max(0, Math.floor(this.limit) || 0);
    const top = Array.isArray(summary?.top) ? summary.top.slice(0, limit) : [];
    const groups = Number(summary?.groups ?? top.length);
    this.#caption.textContent = this.t(groups > top.length ? 'chart.community.largest' : 'chart.community.sizes');
    const rows = this.#rows;
    while (rows.children.length > top.length) rows.lastElementChild.remove();
    while (rows.children.length < top.length) {
      const bar = this.el('span', { class: 'helios-community-chart__bar' });
      rows.append(this.el('li', { class: 'helios-community-chart__row' },
        this.el('span', { class: 'helios-community-chart__name' }),
        this.el('span', { class: 'helios-community-chart__track', 'aria-hidden': 'true' }, bar),
        this.el('span', { class: 'helios-community-chart__size' })));
    }
    const largest = top.reduce((most, item) => Math.max(most, Number(item.size) || 0), 0);
    top.forEach(({ id, size }, index) => {
      const [name, track, count] = rows.children[index].children;
      name.textContent = this.t('chart.community.group', { id: String(id) });
      track.firstElementChild.style.inlineSize = `${largest > 0 ? (100 * size) / largest : 0}%`;
      count.textContent = String(size);
    });
  }
}
