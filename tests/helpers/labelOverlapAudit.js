// Measure actual visible SVG text intersections independently of placement diagnostics.
export async function installLabelOverlapAudit(page) {
  await page.evaluate(() => {
    const s = window.__helios.behavior.labels._system;
    window.audit = { phase: 'before', frames: [] };
    const render = s.renderer.render;
    s.renderer.render = function (...args) {
      const result = render.apply(this, args);
      const rects = Array.from(this.group.querySelectorAll('[data-node-id]'))
        .filter(element => Number(element.style.opacity) > 0.5)
        .map(element => {
          const rect = element.getBoundingClientRect();
          return { id: Number(element.dataset.nodeId), x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        })
        .filter(rect => rect.x + rect.width > 320 && rect.x < innerWidth - 320
          && rect.y + rect.height > 0 && rect.y < innerHeight);
      let overlaps = 0;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          if (width > 0 && height > 0
            && width * height > Math.min(a.width * a.height, b.width * b.height) * 0.15) overlaps++;
        }
      }
      const diagnostics = s.transitionManager.getDiagnostics();
      window.audit.frames.push({
        at: performance.now(), phase: window.audit.phase,
        overlaps, ids: rects.map(rect => rect.id),
        coverage: 1 - diagnostics.targetOnlyCount / Math.max(1, diagnostics.targetCount),
        changes: s.diagnostics._totals.changes,
        replacements: s.diagnostics._totals.replacements,
        conflicts: s._lastRetainedConflictCount,
        forced: s._lastConflictForcedCount,
        reflow: s._lastConflictReflowKeys.size,
      });
      return result;
    };
  });
}
