import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../src/rendering/Camera.js';
import { positionOnFocusPlane } from '../src/ui/panels/InspectorPanel.js';

for (const [mode, projection] of [['2d', 'orthographic'], ['3d', 'orthographic'], ['3d', 'perspective']]) {
  test('inspector places nodes under the pointer: ' + mode + ' ' + projection, () => {
    const camera = new Camera(null, {
      mode, projection, disableControls: true, viewport: { width: 600, height: 400 },
      zoom: 0.0005, distance: 40000,
    });
    camera.pan2D.set([105, -43, 0]);
    camera.pan3D.set([80, -150, 70]);
    camera.rotation.set([0, Math.sin(0.32), 0, Math.cos(0.32)]);
    camera.setTarget([120, 340, -60]);
    const rect = { width: 480, height: 320 };
    const [x, y] = [216, 77];
    const p = positionOnFocusPlane(camera, rect, x, y);
    const m = camera.viewProjectionMatrix;
    const component = i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i];
    const screenX = (1 + component(0) / component(3)) * rect.width / 2;
    const screenY = (1 - component(1) / component(3)) * rect.height / 2;
    assert.ok(Math.abs(screenX - x) < 0.001 && Math.abs(screenY - y) < 0.001);
  });
}
