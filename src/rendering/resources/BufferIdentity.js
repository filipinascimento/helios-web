// Track backing storage without retaining WASM views or old, grown WASM heaps.
export class BufferIdentity {
  constructor() {
    this.ids = new WeakMap();
    this.nextId = 1;
  }

  get(buffer) {
    let id = this.ids.get(buffer);
    if (id === undefined) {
      id = this.nextId++;
      this.ids.set(buffer, id);
    }
    return id;
  }
}
