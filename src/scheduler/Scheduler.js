/**
 * Coordinates layout, geometry, and rendering cycles.
 */
import { createDebugLogger } from '../utilities/DebugLogger.js';

export class Scheduler {
  constructor(options = {}) {
    this.layout = null;
    this.geometryCallback = null;
    this.renderCallback = null;
    this.running = false;
    this._needsLayout = true;
    this._needsGeometry = true;
    this._needsRender = true;
    this._lastTime = 0;
    this._monotonicTime = 0;
    this._raf = null;
    this._scheduledTimers = new Set();
    this._scheduledIntervals = new Set();
    this._scheduledFrames = new Set();
    this._lifecycleListeners = new Set();
    this._lifecycleGeneration = 0;
    this._layoutBusy = false;
    this._layoutActive = false;
    this.layoutEnabled = options.layoutEnabled !== false;
    this.layoutState = this.layoutEnabled ? 'running' : 'stopped';
    this._layoutStartReason = null;
    this._layoutStopReason = null;
    this._layoutStartTimestamp = 0;
    this._layoutEventHandlers = {
      start: typeof options.onLayoutStart === 'function' ? options.onLayoutStart : null,
      stop: typeof options.onLayoutStop === 'function' ? options.onLayoutStop : null,
    };
    this.currentFrame = null;
    this.performanceMonitor = options.performanceMonitor ?? null;
    this.maxFrameInterval =
      options.maxFps && options.maxFps > 0 ? 1000 / options.maxFps : 0;
    this._lastRenderTime = 0;
    this._renderCount = 0;
    this.attributeCallback = null;
    this.attributeUpdateConfig = {
      autoUpdate: options.attributeAutoUpdate === true,
      maxFrameInterval:
        options.attributeMaxFps && options.attributeMaxFps > 0
          ? 1000 / options.attributeMaxFps
          : 0,
      frameSkip:
        Number.isFinite(options.attributeFrameSkip) && options.attributeFrameSkip > 0
          ? Math.floor(options.attributeFrameSkip)
          : 0,
      runWhenIdle: options.attributeRunWhenIdle === true,
    };
    this._attributeTimer = null;
    this._lastAttributeTime = -Infinity;
    this._lastAttributeRenderCount = 0;
    this.renderPump = null;
    this.debug =
      options.debug && typeof options.debug.log === 'function'
        ? options.debug
        : createDebugLogger(options.debug);
    this.debug.log('scheduler', 'Scheduler created', {
      maxFps: options.maxFps ?? null,
      throttled: this.maxFrameInterval > 0,
      attributeAutoUpdate: this.attributeUpdateConfig.autoUpdate,
      attributeMaxFps: options.attributeMaxFps ?? null,
      attributeFrameSkip: this.attributeUpdateConfig.frameSkip,
      layoutEnabled: this.layoutEnabled,
    });
  }

  _resolveDisabledLayoutState(reason = null) {
    return reason === 'alpha-min' || reason === 'idle' || reason === 'temperature'
      ? 'idle'
      : 'stopped';
  }

  getLayoutState() {
    return this.layoutState;
  }

  setLayout(layout) {
    this.layout = layout;
    this.debug.log('scheduler', 'Layout attached', { layout: layout?.constructor?.name });
    this.requestLayout();
  }

  setGeometryCallback(callback) {
    this.geometryCallback = callback;
    this.debug.log('scheduler', 'Geometry callback registered');
    this.requestGeometry();
  }

  setRenderCallback(callback) {
    this.renderCallback = callback;
    this.debug.log('scheduler', 'Render callback registered');
  }

  setRenderPump(callback) {
    this.renderPump = typeof callback === 'function' ? callback : null;
  }

  normalizeTime(timestamp = null) {
    const frameTime = Number.isFinite(this._lastTime) && this._lastTime > 0
      ? this._lastTime
      : 0;
    const elapsedTime = typeof performance?.now === 'function'
      ? performance.now()
      : frameTime;
    // RAF timestamps describe the start of the most recent frame. Scheduler-
    // owned timeouts and asynchronous GPU completions can legitimately occur
    // later, before another RAF tick updates `_lastTime`. Returning only the
    // stale frame timestamp made the next render appear to move backwards in
    // time and could abort the label state machine. Keep layout delta ownership
    // on `_lastTime`, but expose one monotonic elapsed-time clock to scheduled
    // work and render lifecycle consumers.
    const resolved = Math.max(
      frameTime,
      Number.isFinite(elapsedTime) ? elapsedTime : 0,
      Number.isFinite(timestamp) ? Number(timestamp) : 0,
      Number.isFinite(this._monotonicTime) ? this._monotonicTime : 0,
    );
    this._monotonicTime = resolved;
    return resolved;
  }

  now() {
    return this.normalizeTime();
  }

  subscribeLifecycle(listener) {
    if (typeof listener !== 'function') return () => {};
    this._lifecycleListeners.add(listener);
    return () => this._lifecycleListeners.delete(listener);
  }

  getLifecycleGeneration() {
    return this._lifecycleGeneration;
  }

  _emitLifecycle(type, timestamp) {
    if (!this._lifecycleListeners.size) return;
    const detail = {
      type,
      generation: this._lifecycleGeneration,
      timestamp: this.normalizeTime(timestamp),
      running: this.running,
    };
    for (const listener of this._lifecycleListeners) {
      try {
        listener(detail);
      } catch (error) {
        console.warn('Scheduler lifecycle listener failed', error);
      }
    }
  }

  scheduleTimeout(callback, delayMs = 0) {
    if (typeof callback !== 'function') return null;
    const delay = Math.max(0, Number(delayMs) || 0);
    const handle = setTimeout(() => {
      this._scheduledTimers.delete(handle);
      // A Scheduler-owned deadline is elapsed-time work, not a rendered-frame
      // sample. `_lastTime` can legitimately trail while RAF is throttled or
      // the renderer is idle, so deliver the current monotonic time here. The
      // callback remains lifecycle-owned and is still cleared by stop().
      callback(this.now());
    }, delay);
    handle?.unref?.();
    this._scheduledTimers.add(handle);
    return handle;
  }

  clearScheduledTimeout(handle) {
    if (handle == null) return;
    clearTimeout(handle);
    this._scheduledTimers.delete(handle);
  }

  scheduleInterval(callback, delayMs = 0) {
    if (typeof callback !== 'function') return null;
    const delay = Math.max(0, Number(delayMs) || 0);
    const handle = setInterval(() => {
      callback(this.now());
    }, delay);
    handle?.unref?.();
    this._scheduledIntervals.add(handle);
    return handle;
  }

  clearScheduledInterval(handle) {
    if (handle == null) return;
    clearInterval(handle);
    this._scheduledIntervals.delete(handle);
  }

  scheduleFrame(callback) {
    if (typeof callback !== 'function') return null;
    const handle = requestAnimationFrame((timestamp) => {
      this._scheduledFrames.delete(handle);
      // Chromium can quantize `performance.now()` a tenth of a millisecond
      // below the RAF timestamp delivered to this callback. Remember every
      // Scheduler-owned frame timestamp so a following render cannot observe
      // that tiny apparent regression and abort time-based state machines.
      callback(this.normalizeTime(timestamp));
    });
    this._scheduledFrames.add(handle);
    return handle;
  }

  cancelScheduledFrame(handle) {
    if (handle == null) return;
    cancelAnimationFrame(handle);
    this._scheduledFrames.delete(handle);
  }

  requestLayout() {
    // Backwards-compatible signature: requestLayout(reason)
    const reason = arguments.length ? arguments[0] : null;
    if (!this._needsLayout) {
      this.debug.log('scheduler', 'Layout requested');
    }
    this._needsLayout = true;
    if (reason != null) {
      this._layoutStartReason = reason;
    }
  }

  requestGeometry() {
    if (!this._needsGeometry) {
      this.debug.log('scheduler', 'Geometry requested');
    }
    this._needsGeometry = true;
  }

  requestRender() {
    if (!this._needsRender) {
      this.debug.log('scheduler', 'Render requested');
    }
    this._needsRender = true;
  }

  setLayoutEnabled(enabled, reason = null) {
    const next = enabled !== false;
    if (next === this.layoutEnabled) {
      if (!next && reason != null) {
        this._layoutStopReason = reason;
        this.layoutState = this._resolveDisabledLayoutState(reason);
      } else if (next) {
        this.layoutState = 'running';
      }
      return;
    }
    this.layoutEnabled = next;
    if (!next) {
      this._layoutStopReason = reason ?? 'user';
      this._needsLayout = false;
      this.layoutState = this._resolveDisabledLayoutState(this._layoutStopReason);
    } else {
      this._layoutStartReason = reason ?? 'user';
      this._needsLayout = true;
      this.layoutState = 'running';
    }
  }

  setLayoutEventHandlers(handlers = {}) {
    if (typeof handlers.start === 'function') {
      this._layoutEventHandlers.start = handlers.start;
    }
    if (typeof handlers.stop === 'function') {
      this._layoutEventHandlers.stop = handlers.stop;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._lastTime = performance.now();
    this._monotonicTime = Math.max(this._monotonicTime, this._lastTime);
    this._lifecycleGeneration = this._lifecycleGeneration >= Number.MAX_SAFE_INTEGER - 1
      ? 1
      : this._lifecycleGeneration + 1;
    this._lastRenderTime = this._lastTime;
    this._lastAttributeTime = -Infinity;
    this._lastAttributeRenderCount = this._renderCount;
    this.debug.log('scheduler', 'Scheduler started');
    this._emitLifecycle('started', this._lastTime);
    this._restartAttributeTimer();
    this._raf = requestAnimationFrame((ts) => this.tick(ts));
  }

  stop() {
    const stoppedAt = performance.now();
    this._emitLifecycle('stopping', stoppedAt);
    this.running = false;
    if (this._raf !== null) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
    for (const handle of this._scheduledFrames) cancelAnimationFrame(handle);
    this._scheduledFrames.clear();
    for (const handle of this._scheduledTimers) clearTimeout(handle);
    this._scheduledTimers.clear();
    for (const handle of this._scheduledIntervals) clearInterval(handle);
    this._scheduledIntervals.clear();
    this._clearAttributeTimer();
    this._layoutBusy = false;
    if (this._layoutActive) {
      this._layoutActive = false;
      const handler = this._layoutEventHandlers.stop;
      if (handler) {
        handler({
          timestamp: performance.now(),
          durationMs: Math.max(0, performance.now() - (this._layoutStartTimestamp || 0)),
          reason: this._layoutStopReason ?? 'stopped',
        });
      }
    }
    this.debug.log('scheduler', 'Scheduler stopped');
  }

  setAttributeCallback(callback, options = {}) {
    this.attributeCallback = callback;
    this.configureAttributeUpdates(options);
  }

  configureAttributeUpdates(options = {}) {
    const cfg = { ...this.attributeUpdateConfig };
    if (options.autoUpdate != null) {
      cfg.autoUpdate = options.autoUpdate === true;
    }
    if (options.maxFps != null) {
      cfg.maxFrameInterval = options.maxFps > 0 ? 1000 / options.maxFps : 0;
    }
    if (options.frameSkip != null) {
      cfg.frameSkip = Number.isFinite(options.frameSkip) && options.frameSkip > 0
        ? Math.floor(options.frameSkip)
        : 0;
    }
    if (options.runWhenIdle != null) {
      cfg.runWhenIdle = options.runWhenIdle === true;
    }
    this.attributeUpdateConfig = cfg;
    this._restartAttributeTimer();
  }

  _clearAttributeTimer() {
    if (this._attributeTimer) {
      clearTimeout(this._attributeTimer);
      this._attributeTimer = null;
    }
  }

  _restartAttributeTimer() {
    this._clearAttributeTimer();
    if (!this.running || this._externalFrames) return;
    if (!this.attributeUpdateConfig.autoUpdate) return;
    if (!this.attributeUpdateConfig.runWhenIdle) return;
    if (!this.attributeCallback) return;
    const interval = this.attributeUpdateConfig.maxFrameInterval;
    const delay = interval > 0 ? interval : 16;
    this._attributeTimer = setTimeout(() => this._attributeTick(), delay);
  }

  _attributeTick() {
    if (!this.running) return;
    this._maybeRunAttributeUpdate('timer');
    this._restartAttributeTimer();
  }

  _maybeRunAttributeUpdate(reason) {
    if (!this.attributeUpdateConfig.autoUpdate) return;
    if (!this.attributeCallback) return;
    if (!this.currentFrame) return;
    if (!this.attributeUpdateConfig.runWhenIdle && reason !== 'render') return;
    const now = performance.now();
    const elapsed = now - this._lastAttributeTime;
    const interval = this.attributeUpdateConfig.maxFrameInterval;
    if (interval > 0 && elapsed < interval) return;
    const frameSkip = this.attributeUpdateConfig.frameSkip ?? 0;
    const framesSince = this._renderCount - this._lastAttributeRenderCount;
    if (frameSkip > 0 && this._lastAttributeRenderCount > 0 && framesSince < frameSkip + 1) return;
    this._lastAttributeTime = now;
    this._lastAttributeRenderCount = this._renderCount;
    try {
      this.attributeCallback(this.currentFrame);
    } catch (error) {
      console.error('Attribute update failed', { reason, error });
    }
  }

  // Immersive displays supply their own clock and draw the same scene for
  // several eyes. Advance layout and geometry once, without a desktop pass.
  useExternalFrames(signal) {
    this._externalFrames = true;
    if (this._raf !== null) cancelAnimationFrame(this._raf);
    this._raf = null;
    this._clearAttributeTimer();
    signal.addEventListener('abort', () => {
      this._externalFrames = false;
      if (!this.running) return;
      this._restartAttributeTimer();
      this.requestRender();
      this._raf = requestAnimationFrame((ts) => this.tick(ts));
    }, { once: true });
    return (timestamp) => {
      if (this.running && !signal.aborted) this._advance(timestamp, false);
    };
  }

  tick(timestamp) {
    if (!this.running || this._externalFrames) return;
    this._advance(timestamp, true);
    this._raf = requestAnimationFrame((ts) => this.tick(ts));
  }

  _advance(timestamp, drawCanvas) {
    // Learn *every* RAF timestamp before any throttling early return. Chrome
    // may quantize performance.now() 0.1 ms below the RAF timestamp. A later
    // Scheduler timeout must still observe a value at least as new as this
    // frame, even when max-FPS throttling skips the rest of the tick.
    const schedulerTimestamp = this.normalizeTime(timestamp);
    if (this.maxFrameInterval > 0 && timestamp - this._lastRenderTime < this.maxFrameInterval) {
      return;
    }
    const delta = timestamp - this._lastTime;
    this._lastTime = timestamp;
    this._lastRenderTime = timestamp;
    const perf = this.performanceMonitor;

    const layoutWanted = Boolean(
      this.layoutEnabled &&
        this.layout &&
        (this._needsLayout ||
          (typeof this.layout.shouldRun === 'function' && this.layout.shouldRun())),
    );
    const layoutActiveNow = Boolean(layoutWanted || this._layoutBusy);
    if (layoutActiveNow && !this._layoutActive) {
      this._layoutActive = true;
      this._layoutStartTimestamp = timestamp;
      const handler = this._layoutEventHandlers.start;
      if (handler) {
        handler({
          timestamp,
          reason: this._layoutStartReason ?? 'requested',
        });
      }
      this._layoutStartReason = null;
      this._layoutStopReason = null;
    } else if (!layoutActiveNow && this._layoutActive) {
      this._layoutActive = false;
      const handler = this._layoutEventHandlers.stop;
      if (handler) {
        handler({
          timestamp,
          durationMs: Math.max(0, timestamp - (this._layoutStartTimestamp || timestamp)),
          reason: this._layoutStopReason ?? 'idle',
        });
      }
      this._layoutStopReason = null;
      this._layoutStartTimestamp = 0;
    }

    if (layoutWanted && !this._layoutBusy) {
      const layoutStart = perf?.enabled ? performance.now() : 0;
      const finalizeLayout = (changed) => {
        if (layoutStart) {
          perf.record('layout', performance.now() - layoutStart);
        }
        if (changed) {
          this.requestGeometry();
        }
      };
      try {
        const result = this.layout.step(delta);
        this._layoutBusy = result instanceof Promise;
        if (this._layoutBusy) {
          result
            .then((changed) => {
              this._layoutBusy = false;
              finalizeLayout(changed);
            })
            .catch((error) => {
              this._layoutBusy = false;
              if (layoutStart) {
                perf.record('layout', performance.now() - layoutStart);
              }
              console.error('Layout execution failed', error);
            });
        } else {
          finalizeLayout(result);
        }
      } finally {
        this._needsLayout = false;
      }
    }

    if (this.geometryCallback && this._needsGeometry && !this._layoutBusy) {
      const geometryStart = perf?.enabled ? performance.now() : 0;
      this.currentFrame = this.geometryCallback();
      if (geometryStart) {
        perf.record('geometry', performance.now() - geometryStart);
      }
      this._needsGeometry = false;
      this._needsRender = true;
    }

    if (this.renderPump && this.currentFrame) {
      try {
        const wantsRender = this.renderPump({ timestamp: schedulerTimestamp, frame: this.currentFrame });
        if (wantsRender) this.requestRender();
      } catch (error) {
        console.warn('Scheduler render pump failed', error);
      }
    }

    if (drawCanvas && this.renderCallback && this.currentFrame && this._needsRender) {
      // Consume the request before entering the callback so a callback or a
      // render lifecycle listener can request the *next* frame without that
      // request being overwritten when this render completes.
      this._needsRender = false;
      const renderStart = perf?.enabled ? performance.now() : 0;
      const rendered = this.renderCallback(this.currentFrame);
      if (renderStart) {
        perf.record('render', performance.now() - renderStart);
      }
      if (rendered === false) {
        this._needsRender = true;
      } else {
        this._renderCount += 1;
        this._maybeRunAttributeUpdate('render');
      }
    }

    perf?.logIfDue();
  }
}
