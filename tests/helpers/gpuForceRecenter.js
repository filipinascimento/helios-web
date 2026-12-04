const center = [12, -9, 17];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function seedState(capacity, stride = 2, offset = 0, angularMotion = true) {
  const positions = new Float32Array(capacity * 3);
  const velocities = new Float32Array(capacity * 3);
  const active = new Uint32Array(capacity);
  const ids = [];
  for (let id = 0; id < capacity; id += 1) {
    const base = id * 3;
    const x = Math.sin(id * 2.1) * 32;
    const y = Math.cos(id * 1.3) * 21;
    const z = Math.sin(id * 0.17) * 14;
    if (id % stride === offset) {
      active[id] = 1;
      ids.push(id);
      positions.set([70 + x, -63 + y, 42 + z], base);
      if (angularMotion) {
        velocities.set([0.02 * z - 0.04 * y, 0.04 * x - 0.015 * z, 0.015 * y - 0.02 * x], base);
      }
    } else {
      positions.set([700 + id, -900 - id, 999], base);
      velocities.set([18, -22, 7], base);
    }
  }
  return { positions, velocities, active, ids: new Uint32Array(ids), capacity };
}

function initialize(backend, state, preserveDynamicState = false) {
  backend.syncTopology({
    nodeCapacity: state.capacity,
    activeCount: state.ids.length,
    activeIds: state.ids,
    activeMask: state.active,
    neighborStarts: new Uint32Array(state.capacity),
    neighborCounts: new Uint32Array(state.capacity),
    neighbors: new Uint32Array(0),
    neighborLength: 0,
    packedPositions: state.positions,
  }, { preserveDynamicState });
  if (!preserveDynamicState) {
    backend.device.queue.writeBuffer(backend.velocityBuffer, 0, state.velocities);
  }
}

async function readBuffer(backend, buffer) {
  const { device, nodeCapacity } = backend;
  const bytes = nodeCapacity * 12;
  const staging = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, staging, 0, bytes);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    return new Float32Array(staging.getMappedRange().slice(0));
  } finally {
    staging.destroy();
  }
}

function differences(left, right, active) {
  const max = [0, 0, 0];
  for (let i = 0; i < left.length; i += 1) {
    assert(Number.isFinite(left[i]) && Number.isFinite(right[i]), `non-finite component ${i}`);
    const difference = Math.abs(left[i] - right[i]);
    const axis = i % 3;
    max[axis] = Math.max(max[axis], difference);
    if (!active[Math.floor(i / 3)]) assert(difference === 0, `inactive slot ${i} changed`);
  }
  return max;
}

function residuals(positions, velocities, ids, mode) {
  const mean = [0, 0, 0];
  for (const id of ids) {
    for (let axis = 0; axis < 3; axis += 1) mean[axis] += positions[id * 3 + axis];
  }
  const centroid = mean.map((value) => value / ids.length);
  const torque = [0, 0, 0];
  let radiusSquared = 0;
  for (const id of ids) {
    const base = id * 3;
    const r = centroid.map((value, axis) => positions[base + axis] - value);
    const v = Array.from(velocities.subarray(base, base + 3));
    if (mode === '2d') {
      r[2] = 0;
      v[2] = 0;
    }
    for (let axis = 0; axis < 3; axis += 1) {
      const next = (axis + 1) % 3;
      const last = (axis + 2) % 3;
      torque[axis] += r[next] * v[last] - r[last] * v[next];
      radiusSquared += r[axis] * r[axis];
    }
  }
  return {
    offset: Math.hypot(...centroid.map((value, axis) => value - center[axis])),
    angularRate: Math.hypot(...torque) / Math.max(radiusSquared, 1e-6),
  };
}

function createBackend(Delegate, device, parallel) {
  const network = {
    nodeCapacity: 1,
    nodeIndices: new Uint32Array([0]),
    edgeIndices: new Uint32Array(0),
    edgesView: new Uint32Array(0),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({ view: new Float32Array(3) }),
  };
  const delegate = new Delegate({ mode: '2d', componentForces: 'off' });
  delegate.onAttach({ network, backend: 'webgpu', device });
  const backend = delegate._webgpu;
  const encode = backend._encodeRecenter.bind(backend);
  backend._encodeRecenter = (encoder, options) => encode(encoder, { ...options, parallel });
  backend.seed = 23871;
  backend.maxComputeWorkgroupsPerDimension = 8;
  return { delegate, backend };
}

const zeroForces = {
  center, recenter: true, kRepulsion: 0, kAttraction: 0, kGravity: 0, damping: 1, maxStep: 100,
  sampleCount: 1, exactRepulsionThreshold: 1, outputScale: 1, layoutChunkCount: 3,
};

export async function correctionParity(Delegate, device) {
  const serial = createBackend(Delegate, device, false);
  const parallel = createBackend(Delegate, device, true);
  const results = [];
  try {
    for (const mode of ['2d', '3d']) {
      for (const layoutScheduling of ['full', 'chunked']) {
        const angularTests = [
          { rotationDamping: 0, angularMotion: true },
          { rotationDamping: 0.65, angularMotion: true },
          { rotationDamping: 0.65, angularMotion: false },
        ];
        for (const { rotationDamping, angularMotion } of angularTests) {
          const state = seedState(8197, 2, 0, angularMotion);
          for (const { backend } of [serial, parallel]) initialize(backend, state);
          const { backend } = parallel;
          const published = backend.getPositionBuffer();
          const initial = residuals(state.positions, state.velocities, state.ids, mode);
          const options = { ...zeroForces, mode, layoutScheduling, rotationDamping };
          for (let i = 0; i < (layoutScheduling === 'full' ? 1 : 3); i += 1) {
            assert(serial.backend.step(options) && backend.step(options), 'solver step did not submit');
            assert(backend.getPositionBuffer() === published, 'output buffer identity changed');
            if (layoutScheduling === 'chunked' && i < 2) {
              assert(backend.sampleFrame === 0, 'partial sweep advanced the simulation epoch');
            }
          }
          const [posSerial, posParallel, velSerial, velParallel] = await Promise.all([
            serial.backend.readPositionSnapshot(), backend.readPositionSnapshot(),
            readBuffer(serial.backend, serial.backend.velocityBuffer), readBuffer(backend, backend.velocityBuffer),
          ]);
          const positionError = differences(posSerial, posParallel, state.active);
          const velocityError = differences(velSerial, velParallel, state.active);
          assert(Math.max(...positionError, ...velocityError) < 0.002, 'component-wise tolerance exceeded');
          differences(state.positions, posParallel, state.active);
          differences(state.velocities, velParallel, state.active);
          const residual = residuals(posParallel, velParallel, state.ids, mode);
          assert(residual.offset < 0.002, 'translation correction left centroid drift');
          if (!angularMotion) {
            assert(residual.angularRate < 1e-7, 'rotation damping added motion to a static layout');
          } else if (rotationDamping > 0) {
            assert(residual.angularRate < initial.angularRate * 0.8, 'angular damping did not reduce residual motion');
          }
          results.push({ mode, layoutScheduling, rotationDamping, angularMotion, positionError, velocityError, residual });
        }
      }
    }
    initialize(parallel.backend, seedState(1, 2, 1));
    assert(!parallel.backend.step(zeroForces), 'empty membership submitted a sweep');
    initialize(parallel.backend, seedState(1));
    assert(parallel.backend.step({ ...zeroForces, mode: '3d', rotationDamping: 1 }), 'singleton sweep failed');
    const singleton = await parallel.backend.readPositionSnapshot();
    assert(singleton.every((value, axis) => Math.abs(value - center[axis]) < 0.001), 'singleton correction missed center');
    return results;
  } finally {
    serial.delegate.dispose();
    parallel.delegate.dispose();
  }
}

export async function publicationOrder(Delegate, device) {
  const { delegate, backend } = createBackend(Delegate, device, true);
  const expected = (p, v, epoch, scale, axis) => center[axis] + (p + v * epoch - center[axis]) * scale;
  const close = (actual, want) => Math.abs(actual - want) < 0.0005;
  try {
    const state = seedState(14);
    initialize(backend, state);
    const published = backend.getPositionBuffer();
    const simulation = backend.positionBuffer;
    const simulationVelocity = backend.velocityBuffer;
    const outputScale = 1.4;
    const step = { ...zeroForces, mode: '3d', recenter: false, outputScale, layoutScheduling: 'full' };
    const ids = new Uint32Array([0, 10]);
    assert(backend.step(step), 'first full sweep failed');
    assert(backend.positionBuffer !== simulation && backend.velocityBuffer !== simulationVelocity, 'full sweep kept same pair');
    const firstRead = backend._readNodePositionsById(ids);
    assert(backend.step(step), 'second full sweep failed');
    assert(backend.positionBuffer === simulation && backend.velocityBuffer === simulationVelocity, 'second full sweep did not restore pair parity');
    const first = await firstRead;
    const second = await backend.readNodePositionsById(ids);
    for (let i = 0; i < first.length; i += 1) {
      const slot = ids[Math.floor(i / 3)] * 3 + i % 3;
      assert(close(first[i], expected(state.positions[slot], state.velocities[slot], 1, outputScale, i % 3)), 'in-flight read saw a newer epoch');
      assert(close(second[i], expected(state.positions[slot], state.velocities[slot], 2, outputScale, i % 3)), 'second read missed current epoch');
    }
    const chunked = { ...step, layoutScheduling: 'chunked' };
    assert(backend.step(chunked), 'first chunk failed');
    const partial = await backend.readNodePositionsById(ids);
    const paused = await backend.readNodePositionsById(ids);
    assert(partial.every((value, index) => value === paused[index]), 'paused partial output changed');
    assert(backend.positionBuffer === simulation && backend.sampleFrame === 2, 'partial sweep swapped simulation');
    for (let i = 0; i < 6; i += 1) {
      const slot = ids[Math.floor(i / 3)] * 3 + i % 3;
      assert(close(partial[i], expected(state.positions[slot], state.velocities[slot], i < 3 ? 3 : 2, outputScale, i % 3)), 'partial output chunk boundary was wrong');
    }
    const filtered = seedState(state.capacity, 4);
    initialize(backend, filtered, true);
    assert(backend.layoutChunkOffset === 5, 'filter restarted the preserved partial sweep');
    assert(backend.step(chunked) && backend.step(chunked), 'chunked resume failed');
    assert(backend.sampleFrame === 3 && backend.positionBuffer !== simulation, 'completed chunked sweep failed to swap');
    assert(backend.getPositionBuffer() === published, 'published buffer changed during a sweep');
    const completed = await backend.readNodePositionsById(ids);
    assert(completed.every((value, i) => close(value, partial[i])), 'in-flight membership change published unexpected positions');

    const before = await readBuffer(backend, backend.positionBuffer);
    assert(backend.step({ ...step, recenter: true }), 'filtered full sweep failed');
    const after = await readBuffer(backend, backend.positionBuffer);
    differences(before, after, filtered.active);
    assert(backend.getPositionBuffer() === published, 'same-capacity filter replaced published buffer');

    const grown = seedState(1025, 2, 1);
    initialize(backend, grown);
    assert(backend.getPositionBuffer() !== published, 'capacity growth did not replace published buffer');
    assert(backend.step({ ...step, recenter: true }), 'grown full sweep failed');
    const expanded = await readBuffer(backend, backend.positionBuffer);
    const grownVelocities = await readBuffer(backend, backend.velocityBuffer);
    assert(residuals(expanded, grownVelocities, grown.ids, '3d').offset < 0.002, 'grown active set missed center');
    differences(grown.positions, expanded, grown.active);
    return true;
  } finally {
    delegate.dispose();
  }
}
