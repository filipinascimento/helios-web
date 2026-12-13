// The window of a table: docs/ui/spec/09_data_and_charts.md, section 2 (checks data-window-01 to -05).
import assert from 'node:assert/strict';
import test from 'node:test';
import { TableWindow, TABLE_MAX_TRACK } from '../src/ui/components/data/TableWindow.js';

test('data-window-01: 77 rows in a 300 pixel viewport', () => {
  const rows = new TableWindow();
  const top = rows.update({ count: 77, viewportHeight: 300, scrollTop: 0 });
  assert.equal(top.trackHeight, 77 * 28 + 31);
  assert.equal(top.scrollTop, 0);
  assert.deepEqual([top.firstVisible, top.pastVisible], [0, Math.ceil((300 - 31) / 28)]);
  assert.deepEqual([top.first, top.end], [0, 10 + 4]);
  assert.equal(top.before, 0);
  assert.equal(top.after, top.trackHeight - 31 - 14 * 28);

  const moved = rows.update({ count: 77, viewportHeight: 300, scrollTop: 280 });
  assert.deepEqual([moved.firstVisible, moved.pastVisible], [10, Math.ceil((280 + 269) / 28)]);
  assert.deepEqual([moved.first, moved.end], [6, 20 + 4]);
  // The drawn rows start where the rows before them would end.
  assert.equal(moved.before, 6 * 28);
  assert.equal(moved.before + (moved.end - moved.first) * 28 + moved.after + 31, moved.trackHeight);

  const bottom = rows.update({ count: 77, viewportHeight: 300, scrollTop: 1e9 });
  assert.equal(bottom.scrollTop, 77 * 28 + 31 - 300);
  assert.equal(bottom.pastVisible, 77);
  assert.equal(bottom.end, 77);
  assert.equal(bottom.after, 0);
});

test('data-window-01: no rows, and a measured head', () => {
  const rows = new TableWindow();
  const empty = rows.update({ count: 0, viewportHeight: 300, scrollTop: 40 });
  assert.deepEqual(empty, { trackHeight: 31, scrollTop: 0, first: 0, end: 0, firstVisible: 0, pastVisible: 0, before: 0, after: 0 });
  const tall = rows.update({ count: 10, viewportHeight: 200, scrollTop: 0, headHeight: 44 });
  assert.equal(tall.trackHeight, 10 * 28 + 44);
  assert.equal(tall.pastVisible, Math.ceil((200 - 44) / 28));
});

test('data-window-02: a million rows have a track of 8,000,000 pixels with both ends reachable', () => {
  const rows = new TableWindow();
  const top = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: 0 });
  assert.equal(top.trackHeight, TABLE_MAX_TRACK);
  assert.equal(top.firstVisible, 0);
  const bottom = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: TABLE_MAX_TRACK - 300 });
  assert.equal(bottom.pastVisible, 1_000_000);
  assert.equal(bottom.end, 1_000_000);
  assert.equal(bottom.after, 0);
});

test('data-window-03: ten wheel steps of 100 pixels from the top of a million rows end at row floor(1000 / 28)', () => {
  const rows = new TableWindow();
  let scrollTop = 0;
  let last = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop });
  let rebased = 0;
  for (let step = 0; step < 10; step += 1) {
    scrollTop = last.scrollTop + 100;
    last = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop });
    // The viewport is given the position the window returns.
    if (last.scrollTop !== scrollTop) rebased += 1;
  }
  assert.equal(last.firstVisible, Math.floor(1000 / 28));
  assert.ok(rebased >= 1, 'the track was put back at least once');
  // The rows stay where the reader left them through a rebase: the spacer moves with the track.
  assert.equal(last.before, last.scrollTop + last.first * 28 - 1000);
});

test('data-window-04: a jump to half of the track lands within one viewport of row 500,000', () => {
  const rows = new TableWindow();
  rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: 0 });
  const half = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: (TABLE_MAX_TRACK - 300) / 2 });
  assert.ok(Math.abs(half.firstVisible - 500_000) <= Math.ceil(300 / 28), String(half.firstVisible));
  assert.equal(half.scrollTop, (TABLE_MAX_TRACK - 300) / 2);
});

test('data-window-05: the number of drawn rows is bounded, over random inputs', () => {
  // A small generator with a fixed seed: the same inputs in every run.
  let seed = 0x2f6e2b1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let round = 0; round < 400; round += 1) {
    const rowHeight = 12 + Math.floor(random() * 40);
    const overscan = Math.floor(random() * 8);
    const count = Math.floor(random() ** 3 * 50_000_000);
    const viewportHeight = 40 + Math.floor(random() * 1400);
    const rows = new TableWindow({ rowHeight, overscan });
    let scrollTop = 0;
    for (let move = 0; move < 30; move += 1) {
      const kind = random();
      if (kind < 0.5) scrollTop += (random() - 0.4) * 240;
      else if (kind < 0.8) scrollTop = random() * 8_200_000;
      else scrollTop += (random() - 0.5) * 3 * viewportHeight;
      const drawn = rows.update({ count, viewportHeight, scrollTop });
      scrollTop = drawn.scrollTop;
      const context = JSON.stringify({ rowHeight, overscan, count, viewportHeight, scrollTop, drawn });
      assert.ok(drawn.end - drawn.first <= Math.ceil(viewportHeight / rowHeight) + 2 * overscan + 1, context);
      assert.ok(drawn.first >= 0 && drawn.end <= count && drawn.first <= drawn.end, context);
      assert.ok(drawn.first <= drawn.firstVisible && drawn.pastVisible <= drawn.end, context);
      assert.ok(drawn.trackHeight <= TABLE_MAX_TRACK, context);
      assert.ok(drawn.before >= 0 && drawn.after >= 0, context);
      // The drawn rows never leave the track.
      assert.ok(drawn.before + (drawn.end - drawn.first) * rowHeight <= drawn.trackHeight + viewportHeight, context);
    }
  }
});

test('scrollTopFor brings a row into view, exactly, at any size', () => {
  for (const count of [77, 1_000_000, 100_000_000]) {
    const rows = new TableWindow();
    rows.update({ count, viewportHeight: 300, scrollTop: 0 });
    for (const row of [0, 3, 40, Math.floor(count / 3), count - 12, count - 1]) {
      for (const align of ['start', 'end', 'nearest']) {
        const scrollTop = rows.scrollTopFor(row, align);
        const drawn = rows.update({ count, viewportHeight: 300, scrollTop });
        assert.equal(drawn.scrollTop, scrollTop, `${count} ${row} ${align}: no rebase follows`);
        assert.ok(drawn.firstVisible <= row && row < drawn.pastVisible, `${count} ${row} ${align}: ${drawn.firstVisible} to ${drawn.pastVisible}`);
        // A row that is in view is whole: it starts at or after the head and ends at or before the viewport's end.
        if (align === 'start' && row < count - 10) assert.equal(drawn.firstVisible, row, `${count} ${row}`);
      }
    }
    // A row in view already is not moved by 'nearest'.
    const at = rows.scrollTopFor(Math.floor(count / 2), 'start');
    rows.update({ count, viewportHeight: 300, scrollTop: at });
    assert.equal(rows.scrollTopFor(Math.floor(count / 2) + 2, 'nearest'), at);
  }
  assert.equal(new TableWindow().scrollTopFor(5), 0, 'no rows: the top');
});

test('reset returns to the top', () => {
  const rows = new TableWindow();
  rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: 4_000_000 });
  rows.reset();
  const top = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: 0 });
  assert.deepEqual([top.firstVisible, top.before], [0, 0]);
});
