import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Scene, Texture, Vector3 } from 'three';
import { WORLD } from '../src/engine/config.js';
import { createGameState } from '../src/engine/gameState.js';
import { map, worldToLane } from '../src/engine/map.js';
import { cutTree, updateTrees } from '../src/engine/trees.js';
import { createEnvironment } from '../src/render3d/environment3d.js';
import { createEnvironmentLayout, forestCanopy } from '../src/render3d/environmentLayout.js';

test('environment layout is seeded and both biomes have primary and secondary scenery', () => {
  const layout = createEnvironmentLayout();
  assert.deepEqual(layout, createEnvironmentLayout(2200));
  assert.notDeepEqual(layout, createEnvironmentLayout(2201));
  for (const team of ['radiant', 'dire']) {
    assert.ok(layout.primary.some((entry) => entry.team === team && entry.height >= 60));
    assert.ok(layout.secondary.some((entry) => entry.team === team && entry.kind === (team === 'dire' ? 'brazier' : 'lantern')));
  }
  assert.ok(layout.secondary.some(({ kind }) => kind === 'fissure'));
  assert.ok(layout.secondary.every(({ x, y, height }) =>
    height <= (Math.abs(worldToLane(x, y).along) >= 1345 - 1e-8 ? 33 : 29)));
  assert.ok(Object.values(layout).flat().every(({ kind }) =>
    ['mossRock', 'basalt', 'brush', 'fissure', 'tuft', 'lantern', 'brazier'].includes(kind)));
});

test('cutting and regrowing a tree only toggles the existing crown and stump instances', () => {
  const scene = new Scene();
  const state = createGameState();
  const environment = createEnvironment(scene, new Texture());
  const tree = state.trees[0];
  environment.update(state);
  const kind = forestCanopy(tree);
  const crown = scene.getObjectByName(kind);
  const stumps = scene.getObjectByName(kind + ' stumps');
  const geometry = crown.geometry;
  assert.ok(crown.isInstancedMesh && stumps.isInstancedMesh);
  const matrix = new Matrix4();
  const scale = (mesh) => {
    mesh.getMatrixAt(0, matrix);
    return new Vector3().setFromMatrixScale(matrix).length();
  };
  assert.ok(scale(crown) > 0);
  assert.equal(scale(stumps), 0);
  cutTree(tree, state);
  environment.update(state);
  assert.equal(scale(crown), 0);
  assert.ok(scale(stumps) > 0);
  updateTrees(state, 180);
  environment.update(state);
  assert.ok(scale(crown) > 0);
  assert.equal(scale(stumps), 0);
  assert.equal(scene.getObjectByName(kind), crown);
  assert.equal(crown.geometry, geometry);
});

test('no scenery footprint or tall silhouette approaches the lane or protected landmarks', () => {
  for (const seed of [0, 1, 2200, 4294967295]) {
    for (const { x, y, radius, height, team } of Object.values(createEnvironmentLayout(seed)).flat()) {
      const { along, across } = worldToLane(x, y);
      assert.ok(x >= radius && y >= radius && x + radius <= WORLD.width && y + radius <= WORLD.height);
      assert.equal(team, along < 0 ? 'radiant' : 'dire');
      assert.ok(Math.abs(along) - radius > map.riverHalfWidth);
      assert.ok(Math.abs(across) - radius > map.radiantStairs.halfWidth);
      assert.ok(Math.abs(across) - radius - height * .8 > map.laneHalfWidth);
      for (const tower of map.towers) assert.ok(Math.hypot(x - tower.x, y - tower.y) - radius >= 190);
      for (const base of map.bases) assert.ok(Math.hypot(x - base.x, y - base.y) - radius >= map.fountainRadius + 50);
      for (const rune of map.runeSpots) assert.ok(Math.hypot(x - rune.x, y - rune.y) - radius >= 90);
    }
  }
});
