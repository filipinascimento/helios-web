function normalizeIds(handles, maxCount) {
  const ids = [];
  const seen = new Set();
  for (const handle of handles ?? []) {
    const id = Number(handle?.id ?? handle);
    if (!Number.isInteger(id) || id < 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id >>> 0);
    if (ids.length >= maxCount) break;
  }
  ids.sort((a, b) => a - b);
  return Uint32Array.from(ids);
}

function mergeIds(left, right, maxCount) {
  const merged = new Set();
  for (const source of [left, right]) {
    for (const raw of source ?? []) {
      const id = Number(raw);
      if (!Number.isInteger(id) || id < 0) continue;
      merged.add(id >>> 0);
      if (merged.size >= maxCount) break;
    }
    if (merged.size >= maxCount) break;
  }
  return Uint32Array.from([...merged].sort((a, b) => a - b));
}

function exactTokenMatches(left, right) {
  if (!left || !right) return false;
  return left.rendererGeneration === right.rendererGeneration
    && left.deviceGeneration === right.deviceGeneration
    && left.positionSourceVersion === right.positionSourceVersion
    && left.identityEpoch === right.identityEpoch
    && left.topologyVersion === right.topologyVersion
    && left.filterVersion === right.filterVersion;
}

// Sampling only refreshes geometry. Label membership keeps its independent
// Scheduler deadlines regardless of graph size or the number of reads.
const SMALL_GRAPH_TRACKING = Object.freeze({ intervalMs: 8, fresh: true });
const MEDIUM_GRAPH_TRACKING = Object.freeze({ intervalMs: 16, fresh: true });
const LARGE_GRAPH_TRACKING = Object.freeze({ intervalMs: 33, fresh: true });

function trackingPolicy(activeCount) {
  if (!Number.isFinite(activeCount) || activeCount <= 0) return LARGE_GRAPH_TRACKING;
  if (activeCount <= 4096) return SMALL_GRAPH_TRACKING;
  if (activeCount <= 32768) return MEDIUM_GRAPH_TRACKING;
  return LARGE_GRAPH_TRACKING;
}

/** Sparse current observations for resident labels; never feeds canonical selection. */
export class TrackedLabelObserver {
  constructor(host, options = {}) {
    this.host = host;
    this.maxTrackedObservations = Math.max(1, Math.floor(options.maxTrackedObservations ?? 512));
    this._sampleIntervalOverride = Number.isFinite(options.sampleIntervalMs)
      ? Math.max(0, options.sampleIntervalMs) : null;
    this.sampleIntervalMs = this._sampleIntervalOverride ?? 33;
    this._freshReadback = false;
    this._worldById = new Map();
    this._lastSampleAt = Number.NEGATIVE_INFINITY;
    this._inFlight = null;
    this._pendingResidentIds = null;
    this._pendingCanonicalIds = null;
    this._pendingToken = null;
    this._deferredRetryIds = null;
    this._deferredRetryToken = null;
    this._readyResult = null;
    this._latestSnapshot = null;
    this._generation = 0;
    this._projectIds = new Uint32Array(0);
    this._projectPositions = new Float32Array(0);
    this._currentResidentIds = new Set();
    this._currentCanonicalIds = new Set();
    this._lastUrgentSignature = '';
    this._lastDiagnostics = {
      requestedCount: 0,
      residentRequestedCount: 0,
      urgentRequestedCount: 0,
      targetOnlyRequestedCount: 0,
      projectedCount: 0,
      projectedResidentCount: 0,
      projectedUrgentCount: 0,
      projectedTargetOnlyCount: 0,
      missingWorldCount: 0,
      missingResidentWorldCount: 0,
      missingUrgentWorldCount: 0,
      missingTargetOnlyWorldCount: 0,
      staleWorldCount: 0,
      projectionBatchCount: 0,
      cameraVersion: null,
      positionVersion: null,
    };
  }

  configure(options = {}) {
    if (Number.isFinite(options.maxTrackedObservations)) {
      this.maxTrackedObservations = Math.max(1, Math.floor(options.maxTrackedObservations));
      this._pruneWorldCache();
    }
    if (Number.isFinite(options.sampleIntervalMs)) {
      this._sampleIntervalOverride = Math.max(0, Number(options.sampleIntervalMs));
      this.sampleIntervalMs = this._sampleIntervalOverride;
    } else if (options.sampleIntervalMs === null) {
      this._sampleIntervalOverride = null;
    }
  }

  _updateSamplingPolicy(snapshot) {
    if (this._latestSnapshot && snapshot
      && this._latestSnapshot.positionSourceVersion !== snapshot.positionSourceVersion) {
      this.invalidateRenderer();
    }
    this._latestSnapshot = snapshot;
    const policy = trackingPolicy(snapshot?.activeCount);
    this.sampleIntervalMs = this._sampleIntervalOverride ?? policy.intervalMs;
    this._freshReadback = this._sampleIntervalOverride == null && policy.fresh;
  }

  observe({ handles, residentHandles, canonicalHandles, urgentHandles, snapshot, config, now } = {}) {
    this._updateSamplingPolicy(snapshot);
    const urgentIds = normalizeIds(urgentHandles, Math.min(8, this.maxTrackedObservations));
    const urgentSignature = Array.from(urgentIds).join(',');
    const urgentChanged = urgentSignature !== this._lastUrgentSignature;
    this._lastUrgentSignature = urgentSignature;
    const requestedResidentIds = normalizeIds(
      residentHandles ?? handles,
      this.maxTrackedObservations,
    );
    // Forced overlays are tiny and must not fall off the bounded union when the
    // base resident set happens to be at capacity.
    const residentIds = mergeIds(urgentIds, requestedResidentIds, this.maxTrackedObservations);
    const canonicalIds = normalizeIds(canonicalHandles, this.maxTrackedObservations);
    const ids = mergeIds(residentIds, canonicalIds, this.maxTrackedObservations);
    this._setCurrentRoles(residentIds, canonicalIds);
    this._applyReady(snapshot, now);
    if (!ids.length || !snapshot) return { displayedObservations: [], snapshotToken: snapshot ?? null };

    const residentSet = this._currentResidentIds;
    const urgentSet = new Set(urgentIds);
    const targetOnlyIds = Array.from(ids).filter((id) => (
      !residentSet.has(id) && this._currentCanonicalIds.has(id)
    ));

    const synchronous = this._observeCpu(ids, snapshot, config)
      ?? this._observeRenderedSync(ids, snapshot, now);
    if (synchronous) {
      const projectedIds = new Set(synchronous.map((entry) => Number(entry.id) >>> 0));
      const projectedResidentCount = Array.from(residentIds)
        .filter((id) => projectedIds.has(id)).length;
      const projectedUrgentCount = Array.from(urgentIds)
        .filter((id) => projectedIds.has(id)).length;
      const projectedTargetOnlyCount = targetOnlyIds
        .filter((id) => projectedIds.has(id)).length;
      this._lastSampleAt = now;
      this._lastDiagnostics = {
        requestedCount: ids.length,
        residentRequestedCount: residentIds.length,
        urgentRequestedCount: urgentIds.length,
        targetOnlyRequestedCount: targetOnlyIds.length,
        projectedCount: synchronous.length,
        projectedResidentCount,
        projectedUrgentCount,
        projectedTargetOnlyCount,
        missingWorldCount: Math.max(0, ids.length - synchronous.length),
        missingResidentWorldCount: Math.max(0, residentIds.length - projectedResidentCount),
        missingUrgentWorldCount: Math.max(0, urgentIds.length - projectedUrgentCount),
        missingTargetOnlyWorldCount: Math.max(0, targetOnlyIds.length - projectedTargetOnlyCount),
        staleWorldCount: 0,
        projectionBatchCount: ids.length > 0 ? 1 : 0,
        cameraVersion: snapshot.cameraVersion,
        positionVersion: snapshot.positionVersion,
      };
      return { displayedObservations: synchronous, snapshotToken: snapshot };
    }

    this._ensureProjectionScratch(ids.length);
    let projectionCount = 0;
    let staleWorldCount = 0;
    let residentWorldCount = 0;
    let urgentWorldCount = 0;
    let targetOnlyWorldCount = 0;
    for (const id of ids) {
      const world = this._worldById.get(id);
      if (!world) continue;
      if (residentSet.has(id)) residentWorldCount += 1;
      if (urgentSet.has(id)) urgentWorldCount += 1;
      else if (this._currentCanonicalIds.has(id)) targetOnlyWorldCount += 1;
      if (world.positionVersion !== snapshot.positionVersion) staleWorldCount += 1;
      this._projectIds[projectionCount] = id;
      const offset = projectionCount * 3;
      this._projectPositions[offset] = world.x;
      this._projectPositions[offset + 1] = world.y;
      this._projectPositions[offset + 2] = world.z;
      projectionCount += 1;
    }
    const observations = projectionCount > 0
      ? Array.from(this.host.projectPositions(
          this._projectIds.subarray(0, projectionCount),
          this._projectPositions.subarray(0, projectionCount * 3),
          snapshot,
        ).values())
      : [];
    for (const observation of observations) {
      const world = this._worldById.get(Number(observation.id) >>> 0);
      observation.positionVersion = world?.positionVersion ?? null;
      observation.sampledAt = world?.sampledAt ?? null;
    }
    const projectedIds = new Set(observations.map((entry) => Number(entry.id) >>> 0));
    const projectedResidentCount = Array.from(residentIds)
      .filter((id) => projectedIds.has(id)).length;
    const projectedUrgentCount = Array.from(urgentIds)
      .filter((id) => projectedIds.has(id)).length;
    const projectedTargetOnlyCount = targetOnlyIds
      .filter((id) => projectedIds.has(id)).length;
    this._lastDiagnostics = {
      requestedCount: ids.length,
      residentRequestedCount: residentIds.length,
      urgentRequestedCount: urgentIds.length,
      targetOnlyRequestedCount: targetOnlyIds.length,
      projectedCount: observations.length,
      projectedResidentCount,
      projectedUrgentCount,
      projectedTargetOnlyCount,
      missingWorldCount: Math.max(0, ids.length - projectionCount),
      missingResidentWorldCount: Math.max(0, residentIds.length - residentWorldCount),
      missingUrgentWorldCount: Math.max(0, urgentIds.length - urgentWorldCount),
      missingTargetOnlyWorldCount: Math.max(0, targetOnlyIds.length - targetOnlyWorldCount),
      staleWorldCount,
      projectionBatchCount: projectionCount > 0 ? 1 : 0,
      cameraVersion: snapshot.cameraVersion,
      positionVersion: snapshot.positionVersion,
    };

    const targetSampleDue = (now - this._lastSampleAt) >= this.sampleIntervalMs;
    // A newly requested forced overlay bypasses cadence once when its cached
    // world sample is absent *or stale*. The urgent signature gate prevents a
    // moving layout from turning the same active hover into a read every frame;
    // after this one newest-ID refresh it returns to the ordinary sample rate.
    const urgentStaleOnChange = urgentChanged
      ? Array.from(urgentIds).filter((id) => (
          this._worldById.get(id)?.positionVersion !== snapshot.positionVersion
        ))
      : [];
    if (targetSampleDue || urgentStaleOnChange.length) {
      const staleResidentIds = (targetSampleDue ? Array.from(residentIds) : urgentStaleOnChange).filter((id) => (
        this._worldById.get(id)?.positionVersion !== snapshot.positionVersion
      ));
      const staleCanonicalIds = (targetSampleDue ? targetOnlyIds : []).filter((id) => (
        this._worldById.get(id)?.positionVersion !== snapshot.positionVersion
      ));
      if (staleResidentIds.length) {
        this._queueRead(Uint32Array.from(staleResidentIds), snapshot, 'resident');
      }
      if (staleCanonicalIds.length) {
        this._queueRead(Uint32Array.from(staleCanonicalIds), snapshot, 'canonical');
      }
    }
    return { displayedObservations: observations, snapshotToken: snapshot };
  }

  /**
   * Warm the bounded world-position cache for canonical IDs before enter dwell
   * completes. This is observation-only state and never feeds canonical
   * selection; it lets a newly admitted label follow the current camera on its
   * first visible frame instead of waiting for a post-admission readback.
   */
  prefetch({ handles, candidates, sampledAt, snapshot, now } = {}) {
    // Only a current observed frame can establish a new position source.
    // A completed selection from the previous source must not revive its cache.
    if (this._latestSnapshot && snapshot
      && this._latestSnapshot.positionSourceVersion !== snapshot.positionSourceVersion) return false;
    // Canonical targets carry compact tokens without graph size. A warmup for
    // this same scene must retain the current frame's sampling policy and
    // validation snapshot instead of switching back to the unknown-size tier.
    if (!exactTokenMatches(snapshot, this._latestSnapshot)) this._updateSamplingPolicy(snapshot);
    const ids = normalizeIds(handles, this.maxTrackedObservations);
    if (!ids.length || !snapshot) return false;
    this._currentCanonicalIds = new Set(ids);
    this._applyReady(snapshot);
    // GPU selection already evaluated these world positions. Keep its bounded
    // winning cohort for tracking instead of submitting a second read and
    // drawing newly admitted labels from an older cached layout generation.
    // The original position version remains intact: this is not exact-current
    // geometry when layout has advanced since the reduction was submitted.
    if (Number.isFinite(snapshot.positionVersion)) {
      for (const candidate of candidates ?? []) {
        const id = Number(candidate.id);
        if (!this._currentCanonicalIds.has(id)
          || !Number.isFinite(candidate.worldX) || !Number.isFinite(candidate.worldY)
          || !Number.isFinite(candidate.worldZ)) continue;
        const previous = this._worldById.get(id);
        if (Number.isFinite(previous?.positionVersion)
          && previous.positionVersion >= snapshot.positionVersion) continue;
        this._worldById.delete(id);
        this._worldById.set(id, {
          x: candidate.worldX, y: candidate.worldY, z: candidate.worldZ,
          positionVersion: snapshot.positionVersion,
          sampledAt: Number.isFinite(sampledAt) ? sampledAt : now,
        });
      }
      this._pruneWorldCache();
    }
    const missing = [];
    for (const id of ids) {
      if (this._worldById.get(id)?.positionVersion >= snapshot.positionVersion) continue;
      missing.push(id);
    }
    if (!missing.length) return false;
    this._lastSampleAt = Number.isFinite(now) ? now : this._lastSampleAt;
    this._queueRead(Uint32Array.from(missing), snapshot, 'canonical');
    return true;
  }

  getDiagnostics() {
    let cachedResidentWorldCount = 0;
    let cachedTargetOnlyWorldCount = 0;
    let cachedHistoricalWorldCount = 0;
    for (const id of this._worldById.keys()) {
      if (this._currentResidentIds.has(id)) cachedResidentWorldCount += 1;
      else if (this._currentCanonicalIds.has(id)) cachedTargetOnlyWorldCount += 1;
      else cachedHistoricalWorldCount += 1;
    }
    return {
      ...this._lastDiagnostics,
      cachedWorldCount: this._worldById.size,
      cachedResidentWorldCount,
      cachedTargetOnlyWorldCount,
      cachedHistoricalWorldCount,
      inFlightReadCount: this._inFlight ? 1 : 0,
      pendingReadCount: this._pendingResidentIds?.length || this._pendingCanonicalIds?.length ? 1 : 0,
      deferredRetryCount: this._deferredRetryIds?.length ? 1 : 0,
      maxTrackedObservations: this.maxTrackedObservations,
      sampleIntervalMs: this.sampleIntervalMs,
      readbackMode: this._freshReadback ? 'fresh' : 'cached',
    };
  }

  invalidateIdentity() {
    this._generation += 1;
    this._latestSnapshot = null;
    this._worldById.clear();
    this._readyResult = null;
    this._pendingResidentIds = null;
    this._pendingCanonicalIds = null;
    this._pendingToken = null;
    this._deferredRetryIds = null;
    this._deferredRetryToken = null;
    this._currentResidentIds.clear();
    this._currentCanonicalIds.clear();
    this._lastUrgentSignature = '';
  }

  invalidateRenderer() {
    this._generation += 1;
    this._latestSnapshot = null;
    // Position versions are comparable only within one renderer/device and
    // position-source lifetime. Either can restart its version counter.
    this._worldById.clear();
    this._readyResult = null;
    this._pendingResidentIds = null;
    this._pendingCanonicalIds = null;
    this._pendingToken = null;
    this._deferredRetryIds = null;
    this._deferredRetryToken = null;
    this._lastUrgentSignature = '';
  }

  destroy() {
    this.invalidateIdentity();
    this.host = null;
    this._inFlight = null;
    this._projectIds = new Uint32Array(0);
    this._projectPositions = new Float32Array(0);
  }

  _ensureProjectionScratch(count) {
    if (this._projectIds.length >= count) return;
    let capacity = Math.max(8, this._projectIds.length || 0);
    while (capacity < count) capacity *= 2;
    capacity = Math.min(this.maxTrackedObservations, capacity);
    this._projectIds = new Uint32Array(capacity);
    this._projectPositions = new Float32Array(capacity * 3);
  }

  _setCurrentRoles(residentIds, canonicalIds) {
    this._currentResidentIds = new Set(residentIds);
    this._currentCanonicalIds = new Set(canonicalIds);
    // Refresh insertion order for residents as an additional LRU safeguard.
    // The explicit eviction tiers below remain the source of truth.
    for (const id of residentIds) {
      const world = this._worldById.get(id);
      if (!world) continue;
      this._worldById.delete(id);
      this._worldById.set(id, world);
    }
    this._pruneWorldCache();
  }

  _pruneWorldCache() {
    while (this._worldById.size > this.maxTrackedObservations) {
      let evictedId = null;
      // Canonical IDs from older target generations are disposable first.
      for (const id of this._worldById.keys()) {
        if (this._currentResidentIds.has(id) || this._currentCanonicalIds.has(id)) continue;
        evictedId = id;
        break;
      }
      // If the current union itself exceeds the cap, keep residents before
      // target-only warmups. normalizeIds/mergeIds normally prevents this.
      if (evictedId == null) {
        for (const id of this._worldById.keys()) {
          if (this._currentResidentIds.has(id)) continue;
          evictedId = id;
          break;
        }
      }
      if (evictedId == null) evictedId = this._worldById.keys().next().value;
      this._worldById.delete(evictedId);
    }
  }

  _observeCpu(ids, snapshot, config) {
    let observations = null;
    this._ensureProjectionScratch(ids.length);
    this.host.withCpuSceneSnapshot(config, (scene) => {
      // CPU snapshots are consumed synchronously while the WASM buffer-access
      // guard is active. Reuse the observer-owned bounded scratch buffer here
      // instead of allocating a dense position array on every tracking frame.
      // projectPositions only reads the first ids.length triples.
      const dense = this._projectPositions;
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i];
        const targetOffset = id * 3;
        const outputOffset = i * 3;
        if (targetOffset + 2 >= scene.positions.length) {
          dense[outputOffset] = Number.NaN;
          dense[outputOffset + 1] = Number.NaN;
          dense[outputOffset + 2] = Number.NaN;
          continue;
        }
        const factor = scene.interpolationEnabled ? scene.interpolationFactor : 1;
        for (let component = 0; component < 3; component += 1) {
          const target = Number(scene.positions[targetOffset + component]);
          const source = Number(scene.sourcePositions?.[targetOffset + component]);
          dense[outputOffset + component] = scene.interpolationEnabled && Number.isFinite(source)
            ? source * (1 - factor) + target * factor
            : target;
        }
      }
      observations = Array.from(this.host.projectPositions(ids, dense, snapshot, {
        addressing: 'node-id',
        sizes: scene.sizes,
        outlines: scene.outlines,
        states: scene.states,
      }).values());
      for (const observation of observations) {
        observation.positionVersion = snapshot.positionVersion;
      }
      for (let i = 0; i < ids.length; i += 1) {
        const offset = i * 3;
        if (!Number.isFinite(dense[offset])) continue;
        this._worldById.delete(ids[i]);
        this._worldById.set(ids[i], {
          x: dense[offset],
          y: dense[offset + 1],
          z: dense[offset + 2],
          positionVersion: snapshot.positionVersion,
        });
      }
      this._pruneWorldCache();
      return true;
    }, {
      requestId: snapshot.requestId,
      capturedAt: snapshot.capturedAt,
      frameId: snapshot.frameId,
      configVersion: snapshot.configVersion,
    });
    return observations;
  }

  _observeRenderedSync(ids, snapshot, now) {
    if (typeof this.host?.readRenderedPositionsByIdSync !== 'function') return null;
    let needsCurrentSample = false;
    for (const id of ids) {
      if (this._worldById.get(id)?.positionVersion !== snapshot.positionVersion) {
        needsCurrentSample = true;
        break;
      }
    }
    if (!needsCurrentSample) return null;
    const result = this.host.readRenderedPositionsByIdSync(ids, {
      maxCount: this.maxTrackedObservations,
      priority: 'display-tracking',
    });
    if (
      !result?.positions
      || result.stale === true
      || Number(result.positionVersion) !== Number(snapshot.positionVersion)
    ) return null;
    // A same-frame exact read supersedes every deferred/cache-refresh request
    // for older position generations. Do not leave those requests as a hidden
    // post-layout queue or let their eventual completion overwrite this newer
    // world sample.
    if (
      this._inFlight
      || this._pendingResidentIds?.length
      || this._pendingCanonicalIds?.length
      || this._deferredRetryIds?.length
      || this._readyResult
    ) this._generation += 1;
    this._pendingResidentIds = null;
    this._pendingCanonicalIds = null;
    this._pendingToken = null;
    this._deferredRetryIds = null;
    this._deferredRetryToken = null;
    this._readyResult = null;
    const projected = Array.from(this.host.projectPositions(
      result.ids ?? ids,
      result.positions,
      snapshot,
    ).values());
    const sampledAt = Number.isFinite(result.sampledAt)
      ? Number(result.sampledAt)
      : (Number.isFinite(now) ? Number(now) : snapshot.capturedAt);
    const projectedById = new Map(projected.map((entry) => [Number(entry.id) >>> 0, entry]));
    const resultIds = result.ids ?? ids;
    for (let i = 0; i < resultIds.length; i += 1) {
      if (result.valid && !result.valid[i]) continue;
      const offset = i * 3;
      if (offset + 2 >= result.positions.length) continue;
      const id = Number(resultIds[i]) >>> 0;
      if (!projectedById.has(id)) continue;
      this._worldById.delete(id);
      this._worldById.set(id, {
        x: result.positions[offset],
        y: result.positions[offset + 1],
        z: result.positions[offset + 2],
        positionVersion: result.positionVersion,
        sampledAt,
      });
    }
    for (const observation of projected) {
      observation.positionVersion = result.positionVersion;
      observation.sampledAt = sampledAt;
    }
    this._pruneWorldCache();
    return projected;
  }

  _queueRead(ids, snapshot, kind = 'resident') {
    this._lastSampleAt = this.host?.scheduler?.now?.() ?? this._lastSampleAt;
    if (this._inFlight) {
      // Keep only the newest desired set for each consumer. The eventual read
      // unions residents first with current canonical entrants, so neither
      // path overwrites the other and old target generations never queue.
      if (kind === 'canonical') this._pendingCanonicalIds = new Uint32Array(ids);
      else this._pendingResidentIds = new Uint32Array(ids);
      this._pendingToken = snapshot;
      return;
    }
    if (this._deferredRetryIds?.length) {
      // Preserve the exact cache key that was sent for background refresh.
      // Merging newly desired residents into it would create another cache
      // miss on every progressive membership update and the ready GPU sample
      // would never be consumed. Keep only the newest desired follow-up while
      // this stable cohort is retried on the Scheduler-requested render.
      if (kind === 'canonical') this._pendingCanonicalIds = new Uint32Array(ids);
      else this._pendingResidentIds = new Uint32Array(ids);
      this._pendingToken = snapshot;
      const retryIds = this._deferredRetryIds;
      const retryToken = this._deferredRetryToken;
      this._deferredRetryIds = null;
      this._deferredRetryToken = null;
      this._startRead(retryIds, retryToken);
      return;
    }
    this._startRead(ids, snapshot);
  }

  _startRead(ids, snapshot) {
    const generation = this._generation;
    const token = snapshot;
    const requestIds = new Uint32Array(ids);
    this._inFlight = this.host.readRenderedPositionsById(requestIds, {
      maxCount: this.maxTrackedObservations,
      // The read is bounded by the label cohort, independent of graph size. Returning
      // a cache hit and consuming its background refresh on a later request
      // adds another sampling interval of avoidable layout-tracking latency.
      preferCached: !this._freshReadback,
      deferReadback: !this._freshReadback,
      allowStaleVersion: !this._freshReadback,
      maxStaleAgeMs: Math.max(50, this.sampleIntervalMs * 3),
      priority: 'display-tracking',
    }).then((result) => {
      if (this._generation !== generation) return;
      if (!result?.positions) {
        if (result?.deferred === true || result?.reason === 'target-read-deferred') {
          this._deferredRetryIds = requestIds;
          this._deferredRetryToken = token;
        }
        return;
      }
      // Several sparse reads can complete between frames. Drain the previous
      // completion into the bounded cache before replacing it, or a canonical
      // warmup can silently discard the resident sample. Validate against the
      // latest observed scene so old identities cannot enter the current cache.
      this._applyReady(this._latestSnapshot, this.host?.scheduler?.now?.());
      this._readyResult = { result, token };
    }).catch(() => {
      // A later frame retries through the same bounded path.
    }).finally(() => {
      this._inFlight = null;
      if (this._deferredRetryIds?.length) return;
      if (this._pendingResidentIds?.length || this._pendingCanonicalIds?.length) {
        const pendingIds = mergeIds(
          this._pendingResidentIds,
          this._pendingCanonicalIds,
          this.maxTrackedObservations,
        );
        const pendingToken = this._pendingToken;
        this._pendingResidentIds = null;
        this._pendingCanonicalIds = null;
        this._pendingToken = null;
        this._queueRead(pendingIds, pendingToken, 'resident');
      }
      // Publish/apply the ready sample only after the in-flight marker has
      // cleared. Requesting the render in `then` allowed a synchronous host
      // render to record `data-label-quiescent=false`, after which `finally`
      // cleared the last live work without another render to publish the
      // settled state.
      if (this._readyResult) this.host?.requestRender?.();
    });
  }

  _applyReady(snapshot, now = snapshot?.capturedAt) {
    const ready = this._readyResult;
    if (!ready) return;
    this._readyResult = null;
    if (!exactTokenMatches(ready.token, snapshot)) return;
    const ids = ready.result.ids ?? new Uint32Array(0);
    const positions = ready.result.positions;
    const resolvedPositionVersion = Number.isFinite(ready.result.positionVersion)
      ? Number(ready.result.positionVersion)
      : Number.isFinite(ready.result.version)
        ? Number(ready.result.version)
        : ready.token.positionVersion;
    for (let i = 0; i < ids.length; i += 1) {
      if (ready.result.valid && !ready.result.valid[i]) continue;
      const offset = i * 3;
      if (offset + 2 >= positions.length || !Number.isFinite(positions[offset])) continue;
      const id = Number(ids[i]) >>> 0;
      const previous = this._worldById.get(id);
      if (Number.isFinite(previous?.positionVersion)
        && previous.positionVersion >= resolvedPositionVersion) continue;
      this._worldById.delete(id);
      this._worldById.set(id, {
        x: positions[offset],
        y: positions[offset + 1],
        z: positions[offset + 2],
        positionVersion: resolvedPositionVersion,
        // Cached GPU samples keep their real acquisition time. Treating an old
        // cache hit as sampled "now" repeatedly renewed stale geometry and
        // allowed a label to remain attached to a node's former region.
        sampledAt: Number.isFinite(ready.result.sampledAt)
          ? Number(ready.result.sampledAt)
          : (Number.isFinite(now) ? Number(now) : ready.token.capturedAt),
      });
    }
    this._pruneWorldCache();
  }
}

export default TrackedLabelObserver;
