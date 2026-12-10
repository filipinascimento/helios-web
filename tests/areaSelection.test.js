import test from 'node:test';
import assert from 'node:assert/strict';
import { areaPolygon, readAreaNodeIds } from '../src/rendering/areaPicking.js';

// IDs from the displayed top-left; device readback comes back in backend row order.
const rows = [
  [0, 0x80000017, 2, 3],
  [1, 7, 8, 5],
  [3, 0x80000017, 9, 2],
  [5, 4, 2, 1],
];
for (const type of ['webgpu', 'webgl2']) {
  test(type + ': concave lasso, DPR, bounded readback and sparse unsigned IDs', async () => {
    const reads = [];
    const target = { width: 4, height: 4 };
    const device = { type, readPixels(_, rect) {
      reads.push(rect);
      const bytes = new Uint8Array(rect.width * rect.height * 4);
      const view = new DataView(bytes.buffer);
      for (let row = 0; row < rect.height; row++) {
        const y = type === 'webgl2' ? 3 - rect.y - row : rect.y + row;
        for (let x = 0; x < rect.width; x++) {
          view.setUint32(4 * (row * rect.width + x), rows[y][rect.x + x] + 1, true);
        }
      }
      return bytes;
    } };
    const polygon = areaPolygon({ polygon: [[0,0], [1.5,0], [1.5,0.5], [0.5,0.5], [0.5,1], [0,1]] });
    assert.deepEqual(await readAreaNodeIds(device, target, polygon, 2, 2), [0, 0x80000017, 2, 1]);
    assert.deepEqual(reads, [{x:0, y:type === 'webgl2' ? 2 : 0, width:3, height:2}]);
    assert.deepEqual(await readAreaNodeIds(device, target, areaPolygon({rectangle: [-6,-2,-3,2]}), 1, 1), []);
    assert.equal(reads.length, 1);
    assert.deepEqual(await readAreaNodeIds(device, target, areaPolygon({rectangle: [3, 3, 1, 1]}), 1, 1), [7, 8, 0x80000017, 9]);
  });
}
test('rejects malformed input', () => {
  for (const area of [null, {rectangle: [NaN, 1, 2, 3]}, {polygon: [[0,0],[1,1]]}, {rectangle:[0,0,1,1],polygon:[]}]) {
    assert.throws(() => areaPolygon(area), TypeError);
  }
});
