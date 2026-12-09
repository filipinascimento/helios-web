import { createTooltipManager } from '../controls/createTooltipManager.js';

function resolveContainer(element) {
  if (element instanceof HTMLElement) return element;
  const div = document.createElement('div');
  if (element != null) div.textContent = String(element);
  return div;
}

function resolveVariantClassName(variant) {
  if (typeof variant !== 'string') return '';
  const cleaned = variant.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '');
  if (!cleaned) return '';
  return ` helios-ui-tabs--${cleaned}`;
}

/**
 * Small tabbed panel primitive used by the optional Helios UI.
 *
 * @public
 * @apiSection User Interface
 * @param {object} [options] - Tab panel options.
 * @param {Array<object>} [options.tabs] - Initial tabs. A tab with an icon element displays its title as a tooltip and accessible name.
 * @param {string} [options.activeId] - Initially active tab id.
 */
export class TabbedPanel {
  constructor(options = {}) {
    this.element = document.createElement('div');
    this.element.className = `helios-ui-tabs${resolveVariantClassName(options.variant)}`;

    this.bar = document.createElement('div');
    this.bar.className = 'helios-ui-tabs__bar';
    this.barLeft = document.createElement('div');
    this.barLeft.className = 'helios-ui-tabs__bar-left';
    this.barRight = document.createElement('div');
    this.barRight.className = 'helios-ui-tabs__bar-right';
    this.content = document.createElement('div');
    this.content.className = 'helios-ui-tabs__content';

    this.bar.appendChild(this.barLeft);
    this.bar.appendChild(this.barRight);
    this.element.appendChild(this.bar);
    this.element.appendChild(this.content);

    this._tabs = new Map();
    this._activeId = null;
    this._onActiveChanged = typeof options.onActiveChanged === 'function' ? options.onActiveChanged : null;

    if (options.barRight) {
      this.barRight.appendChild(resolveContainer(options.barRight));
    }

    const tabs = options.tabs ?? [];
    for (const tab of tabs) this.addTab(tab);
    if (options.activeId) this.setActive(options.activeId);
    if (!this._activeId && tabs.length) this.setActive(tabs[0].id);
  }

  addTab(tab) {
    if (!tab?.id) throw new Error('TabbedPanel.addTab requires tab.id');
    if (this._tabs.has(tab.id)) throw new Error(`Tab "${tab.id}" already exists`);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'helios-ui-tab';
    const title = tab.title ?? tab.id;
    if (tab.icon) {
      button.classList.add('helios-ui-tab--icon');
      button.setAttribute('aria-label', title);
      button.appendChild(tab.icon);
      this._tooltips ??= createTooltipManager({ compact: true });
      this._tooltips.attachTooltip(button, title);
    } else {
      button.textContent = title;
    }
    button.addEventListener('click', () => this.setActive(tab.id));

    const panel = document.createElement('div');
    panel.className = 'helios-ui-tabpanel';
    panel.dataset.tabId = tab.id;
    panel.appendChild(resolveContainer(tab.content));

    this.barLeft.appendChild(button);
    this.content.appendChild(panel);
    this._tabs.set(tab.id, { id: tab.id, button, panel });

    if (!this._activeId) this.setActive(tab.id);
    return tab.id;
  }

  setActive(id) {
    if (!this._tabs.has(id)) return;
    this._activeId = id;
    for (const [tabId, tab] of this._tabs.entries()) {
      const active = tabId === id;
      tab.button.dataset.active = active ? 'true' : 'false';
      tab.button.setAttribute('aria-pressed', String(active));
      tab.panel.dataset.active = active ? 'true' : 'false';
    }
    if (this._onActiveChanged) {
      try {
        this._onActiveChanged(id);
      } catch (error) {
        console.warn('[HeliosUI][TabbedPanel] Active tab callback failed.', error);
      }
    }
  }

  activeId() {
    return this._activeId;
  }

  destroy() {
    this._tooltips?.destroy();
    this.element.remove();
    this._tabs.clear();
    this._activeId = null;
  }
}
