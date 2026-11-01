// Benchmark-only capture validation. Never changes label settings, history,
// scheduling, membership or graph buffers; it observes the existing idle signal.
export function labelCaptureReady(state) {
  return state.labels.length > 0 && state.quiescent === true
    && Object.values(state.pending).every(value => value === 0 || value === false);
}

export function readLabelCaptureState(helios) {
  const layer = document.querySelector('.helios-label-layer');
  const diagnostics = helios.getBehavior('labels').getDiagnostics({ includeHistory: false });
  const labels = [...document.querySelectorAll('.helios-label-layer text[data-node-id]')]
    .map(node => ({ id: node.dataset.nodeId, text: node.textContent,
      x: node.getAttribute('x'), y: node.getAttribute('y'), transform: node.getAttribute('transform'),
      opacity: node.getAttribute('opacity'), style: node.getAttribute('style'),
      parentTransform: node.parentElement?.getAttribute('transform') ?? null,
      parentOpacity: node.parentElement?.getAttribute('opacity') ?? null }))
    .sort((a, b) => Number(a.id) - Number(b.id));
  return { labels, quiescent: layer?.dataset.labelQuiescent === 'true',
    pending: {
      reduction: diagnostics.async.inFlightReductionCount,
      pendingReduction: diagnostics.async.pendingReductionCount,
      tracking: diagnostics.tracking.inFlightReadCount,
      pendingTracking: diagnostics.tracking.pendingReadCount,
      entering: diagnostics.transition.enteringCount,
      exiting: diagnostics.transition.exitingCount,
      moving: diagnostics.transition.placementMovingCount,
      ...Object.fromEntries(['targetWakePending', 'canonicalFramePending', 'canonicalAnimationActive',
        'convergenceWakePending', 'transitionWakePending', 'renderVisibilityWakePending']
        .map(key => [key, diagnostics.pipeline[key]])),
    }, backend: diagnostics.async.reducerBackend,
    blockers: diagnostics.pipeline.lastQuiescenceBlockers,
  };
}

export async function waitForStableLabels(read, { timeoutMs = 70000, stableMs = 500,
  now = () => performance.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const started = now(), before = read();
  let last = before, previous = null, stableSince = null, polls = 0;
  do {
    last = read(); polls++;
    const signature = JSON.stringify(last.labels);
    if (!labelCaptureReady(last)) stableSince = null;
    else if (stableSince == null || signature !== previous) stableSince = now();
    if (stableSince != null && now() - stableSince >= stableMs) {
      return { waitMs: now() - started, polls, stableMs, before, after: last };
    }
    previous = signature;
    await sleep(100);
  } while (now() - started < timeoutMs);
  throw new Error(`Labels did not become idle and stable: ${JSON.stringify({ count: last.labels.length,
    quiescent: last.quiescent, pending: last.pending, blockers: last.blockers })}`);
}
