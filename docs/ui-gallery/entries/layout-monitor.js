import { HeliosLayoutMonitor } from '../../../src/ui/index.js';

// What the monitor asks of a layout behavior, without an engine.
function layout({ state = 'running', temperature = true } = {}) {
  const target = new EventTarget();
  let run = state;
  let alpha = 1;
  const say = (reason) => target.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  const bindings = temperature ? [{
    key: 'alphaCurrent',
    label: 'Temp.',
    type: 'display',
    get: () => { alpha *= 0.9; return alpha; },
    format: (value) => Number(value).toFixed(4),
    history: { length: 20, sampleMs: 400, scale: 'log', min: 0.001, max: 1 },
  }] : [];
  return {
    runState: () => run,
    start() { run = 'running'; say('layout-start'); },
    stop() { run = 'stopped'; say('layout-stop'); },
    reheat() { alpha = 1; say('reheat'); },
    descriptor: () => ({ key: temperature ? 'gpu-force' : 'jitter', dynamic: true, bindings }),
    on(type, handler) {
      target.addEventListener(type, handler);
      return () => target.removeEventListener(type, handler);
    },
  };
}

/** Gallery entry of `HeliosLayoutMonitor`. */
export default {
  id: 'layout-monitor',
  title: 'Layout monitor',
  component: HeliosLayoutMonitor,
  width: 295,
  states: {
    running: { title: 'Running', build: ({ el }) => el(HeliosLayoutMonitor, { layout: layout() }) },
    idle: { title: 'Idle: it runs and has come to rest', build: ({ el }) => el(HeliosLayoutMonitor, { layout: layout({ state: 'idle' }) }) },
    paused: { title: 'Paused', build: ({ el }) => el(HeliosLayoutMonitor, { layout: layout({ state: 'stopped' }) }) },
    plain: { title: 'A layout without a temperature', build: ({ el }) => el(HeliosLayoutMonitor, { layout: layout({ temperature: false }) }) },
    none: { title: 'No layout', build: ({ el }) => el(HeliosLayoutMonitor, {}) },
  },
};
