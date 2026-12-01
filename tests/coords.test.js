import test from 'node:test';
import assert from 'node:assert/strict';
import {
  engineToWorld, worldToEngine, terrainHeight, clampCamera,
  DEFAULT_ZOOM_DISTANCE, MIN_ZOOM_DISTANCE, MAX_ZOOM_DISTANCE, clampZoomDistance,
} from '../src/render3d/coords.js';
import { laneToWorld, map } from '../src/engine/map.js';
test('coordinates preserve map orientation and elevation', () => {
  const world = engineToWorld(100, 1900, 0.5);
  assert.deepEqual(world, { x: 100, y: 21, z: 1900 });
  assert.deepEqual(worldToEngine(world), { x: 100, y: 1900 });
  for (const sign of [-1, 1])
    for (const [along, across, h] of [
      [0, 0, 0],
      [300, 0, 42],
      [166, 0, 21],
      [166, 140, 42],
    ]) {
      const p = laneToWorld(sign * along, across);
      assert.ok(Math.abs(terrainHeight(p.x, p.y) - h) < 1e-8);
    }
  assert.deepEqual(clampCamera(-2, 3000), { x: 0, y: 2400 });
  for (const { x, y } of map.bases) assert.deepEqual(clampCamera(x, y), { x, y });
});

test('camera zoom clamps at half the default distance and at the default distance', () => {
  assert.equal(DEFAULT_ZOOM_DISTANCE, 660);
  assert.equal(MAX_ZOOM_DISTANCE, DEFAULT_ZOOM_DISTANCE);
  assert.equal(MIN_ZOOM_DISTANCE, 330);
  assert.equal(clampZoomDistance(0), MIN_ZOOM_DISTANCE);
  assert.equal(clampZoomDistance(Infinity), MAX_ZOOM_DISTANCE);
  assert.equal(clampZoomDistance(375), 375);
});
