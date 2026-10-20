// Fixed pass roles own a small number of entries; two entries support alternating
// layout position buffers without growing with graph size or frame count.
export class WebGPUBindGroupCache {
  constructor() {
    this.clear();
  }

  clear() {
    this.device = null;
    this.groups = new Map();
    this.views = new WeakMap();
  }

  getDefaultView(texture) {
    let view = this.views.get(texture);
    if (!view) {
      view = texture.createView();
      this.views.set(texture, view);
    }
    return view;
  }

  // Include every resource identity and any varying offset/range in resources.
  // Contents and uniform values may change in place without changing bindings.
  get(device, role, layout, resources, createEntries) {
    if (this.device !== device) {
      this.clear();
      this.device = device;
    }
    const entries = this.groups.get(role) ?? [];
    const index = entries.findIndex((entry) => entry.layout === layout
      && entry.resources.length === resources.length
      && entry.resources.every((resource, i) => resource === resources[i]));
    if (index >= 0) {
      if (index > 0) {
        const entry = entries[index];
        entries[index] = entries[0];
        entries[0] = entry;
      }
      return entries[0].group;
    }
    const group = device.createBindGroup({
      label: `Helios ${role}`,
      layout,
      entries: createEntries(),
    });
    entries.unshift({ layout, resources, group });
    entries.length = Math.min(entries.length, 2);
    this.groups.set(role, entries);
    return group;
  }
}
