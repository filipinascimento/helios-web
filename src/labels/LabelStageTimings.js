const DEFAULT_STAGES = Object.freeze([
  'snapshot',
  'reduction',
  'canonical',
  'tracking',
  'transition',
  'placement',
  'reconcileDom',
  'hoverDom',
]);

function positiveInteger(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function percentile(sorted, ratio) {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index];
}

/**
 * Bounded optional work-clock timings. The injected clock measures computation
 * only; none of these values are visible to Scheduler-time label decisions.
 */
export class LabelStageTimings {
  constructor(options = {}) {
    this.enabled = options.enabled === true;
    this.clock = this.enabled && typeof options.clock === 'function' ? options.clock : null;
    if (this.enabled && !this.clock) {
      throw new TypeError('Enabled label stage timings require an injected work clock');
    }
    this.capacity = positiveInteger(options.capacity, 240);
    this.stages = Object.freeze([...(options.stages ?? DEFAULT_STAGES)]);
    this._samples = new Map(this.stages.map((stage) => [stage, []]));
    this._totals = new Map(this.stages.map((stage) => [stage, {
      count: 0,
      totalMs: 0,
      maxMs: 0,
    }]));
  }

  start() {
    return this.clock ? this.clock() : null;
  }

  finish(stage, startedAt) {
    if (!this.clock || !Number.isFinite(startedAt)) return null;
    if (!this._samples.has(stage)) throw new RangeError(`Unknown label timing stage: ${stage}`);
    const elapsedMs = Math.max(0, Number(this.clock()) - Number(startedAt));
    const samples = this._samples.get(stage);
    samples.push(elapsedMs);
    if (samples.length > this.capacity) samples.shift();
    const totals = this._totals.get(stage);
    totals.count += 1;
    totals.totalMs += elapsedMs;
    totals.maxMs = Math.max(totals.maxMs, elapsedMs);
    return elapsedMs;
  }

  reset() {
    for (const samples of this._samples.values()) samples.length = 0;
    for (const totals of this._totals.values()) {
      totals.count = 0;
      totals.totalMs = 0;
      totals.maxMs = 0;
    }
  }

  getDiagnostics() {
    const stages = {};
    for (const stage of this.stages) {
      const samples = [...this._samples.get(stage)].sort((left, right) => left - right);
      const totals = this._totals.get(stage);
      stages[stage] = {
        count: totals.count,
        retainedSamples: samples.length,
        totalMs: totals.totalMs,
        meanMs: totals.count ? totals.totalMs / totals.count : null,
        p50Ms: percentile(samples, 0.5),
        p95Ms: percentile(samples, 0.95),
        p99Ms: percentile(samples, 0.99),
        maxMs: totals.count ? totals.maxMs : null,
      };
    }
    return {
      enabled: this.enabled,
      capacity: this.capacity,
      stages,
    };
  }
}

export const LABEL_TIMING_STAGES = DEFAULT_STAGES;
