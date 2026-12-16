// The browser moves the badge with the pointer, even between layout frames.
// Keep the hotspot on the arrow tip and the pin clear of the grabbed node.
const pinIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
  '<path d="M2 2v17l4.4-4.5 3.2 6.8 3.3-1.6-3.2-6.6 6.6-.5Z" fill="#20252a" stroke="white" stroke-linejoin="round"/>' +
  '<g transform="translate(23 22) rotate(35)" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M0 2v7" stroke="white" stroke-width="3"/><path d="M0 2v7" stroke="#20252a" stroke-width="1.4"/>' +
  '<path d="M-4-7h8v2L2.5-4v4L5 2v1H-5V2l2.5-2v-4L-4-5Z" fill="#20252a" stroke="white" stroke-width="1.4"/></g></svg>';
const pinCursor = 'url("data:image/svg+xml,' + encodeURIComponent(pinIcon) + '") 2 2, grabbing';

const minusIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g stroke-linejoin="round"><path d="M2 2v16l4-4 3 6 3-1.5-3-6 6-.5Z" fill="#222" stroke="white"/><circle cx="17" cy="17" r="6" fill="#222" stroke="white"/><path d="M14 17h6" stroke="white" stroke-width="2"/></g></svg>';
const deleteCursor = 'url("data:image/svg+xml,' + encodeURIComponent(minusIcon) + '") 2 2, crosshair';

const defaults = Object.freeze({
  idle: false, hoverNode: 'pointer', hoverEdge: 'pointer', pick: 'crosshair',
  pan: 'grabbing', rotate: 'all-scroll', zoomIn: 'zoom-in', zoomOut: 'zoom-out',
  rectangle: 'crosshair', lasso: 'crosshair', moveNodes: 'default', hoverMoveNode: 'grab', dragNodes: 'grabbing',
  pinNodes: pinCursor, addNode: 'crosshair', addEdge: 'crosshair', drawEdge: 'crosshair',
  removeNode: deleteCursor, removeEdge: deleteCursor,
});

// Only the graph canvas and active input overlays participate. Toolbar and
// panel controls keep their own CSS, even when they overlap the graph.
export class InteractionCursors {
  constructor(config = true) {
    this.surfaces = new Map();
    this.states = {};
    this.configure(config);
  }

  configure(config) {
    if (typeof config !== 'boolean') {
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new TypeError('interactionCursors expects a boolean or an action-to-cursor map');
      }
      for (const [key, value] of Object.entries(config)) {
        if (!Object.hasOwn(defaults, key)) throw new RangeError('Unknown cursor action: ' + key);
        if (value !== false && (typeof value !== 'string' || !value.trim()
            || (globalThis.CSS?.supports && !CSS.supports('cursor', value)))) {
          throw new TypeError('Expected a CSS cursor or false for ' + key);
        }
      }
      config = { ...config };
    }
    this.config = config;
    if (config === false) this.states.moveHover = false;
    this.refresh();
  }

  bind(surface) {
    this.surfaces.set(surface, null);
    this.apply(surface);
    return () => {
      this.restore(surface);
      this.surfaces.delete(surface);
    };
  }

  restore(surface) {
    const prior = this.surfaces.get(surface);
    if (prior == null) return;
    if (prior.priority) surface.style.setProperty('cursor', prior.value, prior.priority);
    else surface.style.cursor = prior.value;
    this.surfaces.set(surface, null);
  }

  apply(surface) {
    if (!this.cursor) { this.restore(surface); return; }
    if (this.surfaces.get(surface) === null) {
      this.surfaces.set(surface, {
        value: surface.style.cursor ?? '',
        priority: surface.style.getPropertyPriority?.('cursor'),
      });
    }
    surface.style.cursor = this.cursor;
  }

  set(layer, action) {
    if (this.states[layer] === action) return;
    this.states[layer] = action;
    this.refresh();
  }

  refresh() {
    const { navigation, gesture, zoom, area, editor, inspector, hover } = this.states;
    const tool = editor === 'moveNodes' && this.states.moveHover ? 'hoverMoveNode' : editor;
    const action = navigation || gesture || zoom || area || tool || inspector || hover || 'idle';
    const cursor = this.config !== false && (this.config[action] ?? defaults[action]);
    if (cursor === this.cursor) return;
    this.cursor = cursor;
    for (const surface of this.surfaces.keys()) this.apply(surface);
  }

  zoom(scale) {
    if (this.config === false || scale === 1) return;
    this.set('zoom', scale > 1 ? 'zoomIn' : 'zoomOut');
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => this.set('zoom', null), 150);
  }

  destroy() {
    clearTimeout(this.zoomTimer);
    for (const surface of this.surfaces.keys()) this.restore(surface);
    this.surfaces.clear();
  }
}
