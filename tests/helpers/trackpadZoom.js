// Runs inside the browser against either the fixture or the full app.
export function exerciseTrackpadZoom() {
  const helios = window.__helios;
  helios.cameraControls({ autoFit: false, orbit: false, followTarget: false });
  const camera = helios.renderer.camera;
  const canvas = camera.canvas;
  const rect = canvas.getBoundingClientRect();
  const clientX = Math.round(rect.left + rect.width * 0.7);
  const clientY = Math.round(rect.top + rect.height * 0.4);
  const options = { clientX, clientY, bubbles: true, cancelable: true };
  const consumed = [];
  function wheel(deltaY, ctrlKey = false) {
    consumed.push(!canvas.dispatchEvent(new WheelEvent('wheel', { ...options, deltaY, ctrlKey })));
  }
  function gesture(type, scale) {
    // Safari exposes GestureEvent to listeners but has no public constructor.
    const event = Object.assign(new Event(type, options), { clientX, clientY, scale });
    consumed.push(!canvas.dispatchEvent(event));
  }
  const magnification = () => camera.mode === '2d' ? camera.zoom : 1 / camera.distance;
  const initial = magnification();
  const worldPoint = () => [
    (((clientX - rect.left) / rect.width - 0.5) * camera.viewport.width - camera.pan2D[0]) / camera.zoom,
    ((0.5 - (clientY - rect.top) / rect.height) * camera.viewport.height - camera.pan2D[1]) / camera.zoom,
  ];
  const [x, y] = worldPoint();
  const scroll = window.scrollY;
  const pageScale = window.visualViewport.scale;
  wheel(-120);
  const afterWheel = magnification() / initial;
  wheel(120);
  const afterWheelReversal = magnification() / initial;
  gesture('gesturestart', 1);
  gesture('gesturechange', 1.25);
  gesture('gesturechange', 1.5);
  wheel(-100 * Math.log(1.5), true); // Compatibility event during a native gesture.
  gesture('gestureend', 1.5);
  const afterGesture = magnification() / initial;
  const [afterX, afterY] = worldPoint();
  wheel(100 * Math.log(1.5), true);
  return {
    mode: camera.mode,
    wheel: afterWheel,
    afterWheelReversal,
    gesture: afterGesture,
    afterPinchReversal: magnification() / initial,
    anchorDrift: Math.hypot(afterX - x, afterY - y),
    consumed,
    pageMoved: window.scrollY !== scroll || window.visualViewport.scale !== pageScale,
  };
}
