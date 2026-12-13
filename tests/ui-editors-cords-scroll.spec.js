// The cables of <helios-mapping-board> while a list scrolls: docs/ui/spec/10_editors.md, section 5, check
// edit-cords-04 ("Scrolling a list by 200 pixels with eight cords stays within the frame budget").
//
// The check names a performance trace on a reference machine. What is tested here holds on any machine: what
// the board does for each frame of the scroll. It draws at most once a frame, it creates and removes no element,
// it writes only to the cables, and the callbacks of a frame (the draw and the cable physics) take a fraction of
// the 16 milliseconds a frame has.
import { expect, test } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const FRAME_BUDGET = 16;

test.describe('mapping board: cables while a list scrolls', () => {
  test('edit-cords-04: scrolling a list by 200 pixels with eight cords draws once a frame, creates nothing, and stays within the frame budget', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
    // Every animation frame callback is timed while `__timing` is set.
    await page.addInitScript(() => {
      const costs = [];
      window.__frameCosts = costs;
      const request = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback) => request((time) => {
        if (!window.__timing) {
          callback(time);
          return;
        }
        const start = performance.now();
        try {
          callback(time);
        } finally {
          costs.push({ frame: time, cost: performance.now() - start });
        }
      });
    });
    await mountCustom(page, ({ lib, el }) => {
      const names = Array.from({ length: 48 }, (_, index) => `Metric${index}`);
      const channels = ['color', 'size', 'shape', 'outline', 'opacity', 'label', 'width', 'order']
        .map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), colorToken: '--helios-ui-channel-color' }));
      return el(lib.HeliosMappingBoard, {
        scope: '',
        sources: names.map((name) => ({ name, kind: 'number' })),
        channels,
        // Eight cords, to sources spread over the list: some end on a connector, some at an edge, and the
        // scroll moves rows across both edges.
        connections: Object.fromEntries(channels.map((channel, index) => [channel.id, names[index * 3]])),
      });
    }, { width: 360 });

    const result = await page.evaluate(async () => {
      const board = window.__ui.element;
      await board.updateComplete;
      const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
      const list = board.querySelector('.helios-mapping-board__sources');
      const cables = () => [...board.querySelectorAll('.helios-mapping-board__cable')];
      // The cables come to rest before the measurement: their physics runs for a while after the first draw.
      await new Promise((resolve) => { setTimeout(resolve, 2200); });
      const before = cables();

      // What the scroll changes in the board, by kind and place.
      const mutations = { childList: 0, outsideCables: 0, attributes: 0 };
      const svg = before[0].ownerSVGElement;
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'childList') mutations.childList += 1;
          else if (record.type === 'attributes') {
            mutations.attributes += 1;
            // The grip's value, the clip of the cable layer and the list's own scroll state are the board's; a row is not touched.
            if (!svg.contains(record.target) && record.target !== svg && !record.target.classList.contains('helios-mapping-board__grip')) {
              mutations.outsideCables += 1;
            }
          }
        }
      });
      observer.observe(board, { subtree: true, childList: true, attributes: true });

      // One draw of the board is one call of the cable drawer's update().
      const cords = board.cords;
      const update = cords.update.bind(cords);
      let draws = 0;
      cords.update = (specs) => {
        draws += 1;
        return update(specs);
      };

      const start = list.scrollTop;
      window.__frameCosts.length = 0;
      window.__timing = true;
      // 200 pixels in steps of 4: fifty frames, with several scroll events in some of them.
      const STEPS = 50;
      let frames = 0;
      for (let step = 1; step <= STEPS; step += 1) {
        list.scrollTop = start + step * 4;
        if (step % 5 === 0) list.scrollTop = start + step * 4;   // a second write in the same frame
        await nextFrame();
        frames += 1;
      }
      // The frames in which the cables settle after the last step.
      for (let extra = 0; extra < 4; extra += 1) {
        await nextFrame();
        frames += 1;
      }
      window.__timing = false;
      delete cords.update;
      observer.disconnect();
      const records = observer.takeRecords().length;

      // The cost of each frame: the sum of its callbacks (the board's draw and the cable physics are separate callbacks).
      const perFrame = new Map();
      for (const { frame, cost } of window.__frameCosts) perFrame.set(frame, (perFrame.get(frame) ?? 0) + cost);
      const costs = [...perFrame.values()].sort((a, b) => a - b);
      const after = cables();
      return {
        scrolled: list.scrollTop - start,
        frames,
        draws,
        cords: after.length,
        sameElements: after.length === before.length && after.every((cable, index) => cable === before[index]),
        edges: after.map((cable) => cable.dataset.sourceEdge || 'row').sort(),
        mutations,
        records,
        measured: costs.length,
        worst: costs[costs.length - 1] ?? 0,
        median: costs[Math.floor(costs.length / 2)] ?? 0,
      };
    });

    // What was measured, in the report of the run.
    testInfo.annotations.push({
      type: 'frame cost',
      description: `${result.draws} draws in ${result.frames} frames; worst ${result.worst.toFixed(2)} ms, median ${result.median.toFixed(2)} ms of ${FRAME_BUDGET} ms; ${result.mutations.attributes} attribute writes`,
    });
    expect(result.scrolled).toBe(200);
    expect(result.cords).toBe(8);
    // The scroll moved rows across the edges of the list: cords of each kind were drawn.
    expect(new Set(result.edges).size).toBeGreaterThan(1);
    // At most one draw a frame, however many scroll events a frame had; and the scroll did draw.
    expect(result.draws).toBeGreaterThan(20);
    expect(result.draws).toBeLessThanOrEqual(result.frames);
    // The eight groups are the eight that were there: nothing is created, removed or moved.
    expect(result.sameElements).toBe(true);
    expect(result.mutations.childList).toBe(0);
    expect(result.mutations.outsideCables).toBe(0);
    expect(result.records).toBe(0);
    // The frame budget. The whole of a frame's callbacks is under 16 milliseconds, and the usual frame under a
    // quarter of it, which leaves the rest of the frame to the browser's own scrolling and painting.
    expect(result.measured).toBeGreaterThan(20);
    expect(result.worst).toBeLessThan(FRAME_BUDGET);
    expect(result.median).toBeLessThan(FRAME_BUDGET / 4);
    watch.assertClean();
  });
});
