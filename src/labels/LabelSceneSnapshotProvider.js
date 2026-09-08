function nextRequestId(value) {
  const current = Number.isFinite(value) ? Number(value) : 0;
  return current >= Number.MAX_SAFE_INTEGER - 1 ? 1 : current + 1;
}

/** Captures immutable small-frame inputs and composite freshness tokens. */
export class LabelSceneSnapshotProvider {
  constructor(host) {
    this.host = host;
    this._requestId = 0;
  }

  capture(config, extra = {}) {
    this._requestId = nextRequestId(this._requestId);
    const capturedAt = this.host?.scheduler?.now?.() ?? 0;
    return this.host?.captureFrameSnapshot?.(config, {
      ...extra,
      requestId: this._requestId,
      capturedAt,
    }) ?? null;
  }

  withCpuScene(config, callback, extra = {}) {
    this._requestId = nextRequestId(this._requestId);
    return this.host?.withCpuSceneSnapshot?.(config, callback, {
      ...extra,
      requestId: this._requestId,
      capturedAt: this.host?.scheduler?.now?.() ?? 0,
    }) ?? null;
  }

  destroy() {
    this.host = null;
  }
}

export default LabelSceneSnapshotProvider;
