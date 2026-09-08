export const LABEL_INTERACTION_TRACE_SCHEMA = 'helios-web.label-interaction-trace.v1';

function positiveInteger(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function finiteTime(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(`${label} requires finite Scheduler time`);
  return Number(value);
}

function stableHash(values) {
  let hash = 0x811c9dc5;
  for (const character of JSON.stringify(values)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function identityKey(value) {
  const id = value?.id ?? value?.handle?.id ?? value;
  const epoch = value?.identityEpoch ?? value?.handle?.identityEpoch ?? 0;
  return `${Number(epoch)}:${String(id)}`;
}

function boundedResidents(values, cap) {
  return Array.from(values ?? [])
    .slice(0, cap)
    .map((entry) => ({
      id: entry?.id ?? entry?.handle?.id,
      identityEpoch: entry?.identityEpoch ?? entry?.handle?.identityEpoch ?? 0,
      state: entry?.state ?? null,
      opacity: Number.isFinite(entry?.opacity) ? Number(entry.opacity) : null,
      slot: entry?.slot ?? null,
      offset: entry?.offset && Number.isFinite(entry.offset.x) && Number.isFinite(entry.offset.y)
        ? { x: Number(entry.offset.x), y: Number(entry.offset.y) }
        : null,
      targetOffset: entry?.targetOffset
        && Number.isFinite(entry.targetOffset.x)
        && Number.isFinite(entry.targetOffset.y)
        ? { x: Number(entry.targetOffset.x), y: Number(entry.targetOffset.y) }
        : null,
      rectangle: entry?.rectangle
        && Number.isFinite(entry.rectangle.x)
        && Number.isFinite(entry.rectangle.y)
        && Number.isFinite(entry.rectangle.width)
        && Number.isFinite(entry.rectangle.height)
        ? {
            x: Number(entry.rectangle.x),
            y: Number(entry.rectangle.y),
            width: Number(entry.rectangle.width),
            height: Number(entry.rectangle.height),
          }
        : null,
      plannedRectangle: entry?.plannedRectangle
        && Number.isFinite(entry.plannedRectangle.x)
        && Number.isFinite(entry.plannedRectangle.y)
        && Number.isFinite(entry.plannedRectangle.width)
        && Number.isFinite(entry.plannedRectangle.height)
        ? {
            x: Number(entry.plannedRectangle.x),
            y: Number(entry.plannedRectangle.y),
            width: Number(entry.plannedRectangle.width),
            height: Number(entry.plannedRectangle.height),
          }
        : null,
    }));
}

/** Bounded recorder; it never retains graph-scale position or attribute arrays. */
export function createLabelInteractionTraceRecorder(metadata = {}, options = {}) {
  const caps = Object.freeze({
    inputEvents: positiveInteger(options.maxInputEvents, 4096),
    outputSamples: positiveInteger(options.maxOutputSamples, 4096),
    residentsPerSample: positiveInteger(options.maxResidentsPerSample, 512),
  });
  const inputs = [];
  const outputs = [];
  let lastInputAt = Number.NEGATIVE_INFINITY;
  let lastOutputAt = Number.NEGATIVE_INFINITY;
  return {
    recordInput(event) {
      if (inputs.length >= caps.inputEvents) throw new RangeError('Label input trace cap exceeded');
      const at = finiteTime(event?.at ?? event?.now, 'Label input event');
      if (at < lastInputAt) throw new RangeError('Label input trace time cannot move backwards');
      lastInputAt = at;
      inputs.push({ ...event, at });
    },
    recordOutput(sample) {
      if (outputs.length >= caps.outputSamples) throw new RangeError('Label output trace cap exceeded');
      const at = finiteTime(sample?.at ?? sample?.now ?? sample?.sampledAt, 'Label output sample');
      if (at < lastOutputAt) throw new RangeError('Label output trace time cannot move backwards');
      lastOutputAt = at;
      const residents = boundedResidents(
        sample?.residents ?? sample?.displayed ?? sample?.displayedState,
        caps.residentsPerSample,
      );
      const canonicalKeys = Array.from(sample?.canonical ?? sample?.canonicalKeys ?? [], identityKey).sort();
      const displayedKeys = residents.map(identityKey).sort();
      outputs.push({
        at,
        reason: sample?.reason ?? null,
        canonicalHash: sample?.canonicalHash ?? stableHash(canonicalKeys),
        displayedHash: sample?.displayedHash ?? stableHash(displayedKeys),
        canonicalKeys: canonicalKeys.slice(0, caps.residentsPerSample),
        residents,
        counters: sample?.counters ? { ...sample.counters } : null,
      });
    },
    finalize(extra = {}) {
      return {
        schema: LABEL_INTERACTION_TRACE_SCHEMA,
        metadata: { ...metadata, ...(extra.metadata ?? {}) },
        caps: { ...caps },
        inputs: inputs.map((entry) => ({ ...entry })),
        outputs: outputs.map((entry) => ({
          ...entry,
          canonicalKeys: [...entry.canonicalKeys],
          residents: entry.residents.map((resident) => ({ ...resident })),
          counters: entry.counters ? { ...entry.counters } : null,
        })),
        finalCanonicalHash: outputs.at(-1)?.canonicalHash ?? null,
        finalDisplayedHash: outputs.at(-1)?.displayedHash ?? null,
      };
    },
  };
}

export function createRenderOpportunitySchedule({ startAt = 0, endAt, hz = 60, irregular = null }) {
  const start = finiteTime(startAt, 'Render schedule start');
  const end = finiteTime(endAt, 'Render schedule end');
  if (end < start) throw new RangeError('Render schedule end precedes start');
  const result = [];
  if (Array.isArray(irregular)) {
    for (const value of irregular) {
      const at = finiteTime(value, 'Irregular render opportunity');
      if (at >= start && at <= end) result.push(at);
    }
  } else {
    const interval = 1000 / Math.max(1, Number(hz) || 60);
    for (let at = start; at <= end + 1e-9; at += interval) result.push(at);
  }
  return [...new Set(result)].sort((left, right) => left - right);
}

/** Replays exact Scheduler deadlines independently from render opportunities. */
export function replayLabelInteractionTrace(trace, {
  createRuntime,
  renderOpportunities,
  deadlineEpsilonMs = 1e-9,
} = {}) {
  if (trace?.schema !== LABEL_INTERACTION_TRACE_SCHEMA) throw new TypeError('Unsupported label trace schema');
  if (typeof createRuntime !== 'function') throw new TypeError('createRuntime is required');
  const runtime = createRuntime(trace.metadata ?? {});
  const inputs = [...(trace.inputs ?? [])].sort((left, right) => left.at - right.at);
  const renders = [...(renderOpportunities ?? [])].sort((left, right) => left - right);
  const actions = [];
  const samples = [];
  let inputIndex = 0;
  let renderIndex = 0;
  let guard = 0;
  const recordActions = (values) => {
    for (const value of values ?? []) actions.push({ ...value });
  };
  while (inputIndex < inputs.length || renderIndex < renders.length || Number.isFinite(runtime.nextDeadline?.())) {
    if (++guard > 100000) throw new Error('Label trace replay failed to quiesce');
    const inputAt = inputs[inputIndex]?.at ?? Number.POSITIVE_INFINITY;
    const renderAt = renders[renderIndex] ?? Number.POSITIVE_INFINITY;
    const deadlineAt = runtime.nextDeadline?.() ?? Number.POSITIVE_INFINITY;
    const nextAt = Math.min(inputAt, renderAt, deadlineAt);
    if (!Number.isFinite(nextAt)) break;
    if (deadlineAt <= nextAt + deadlineEpsilonMs) {
      recordActions(runtime.onDeadline?.(deadlineAt));
      continue;
    }
    while (inputs[inputIndex]?.at <= nextAt + deadlineEpsilonMs) {
      recordActions(runtime.onInput?.(inputs[inputIndex]));
      inputIndex += 1;
    }
    while (renders[renderIndex] <= nextAt + deadlineEpsilonMs) {
      const sample = runtime.sample?.(renders[renderIndex]);
      if (sample) samples.push({ ...sample, at: renders[renderIndex] });
      renderIndex += 1;
    }
  }
  return {
    actions,
    samples,
    finalCanonicalHash: runtime.finalCanonicalHash?.() ?? null,
    finalDisplayedHash: runtime.finalDisplayedHash?.() ?? null,
  };
}
