import assert from 'node:assert/strict';
import test from 'node:test';
import { Object3D, Scene } from 'three';
import { MEDIUM_ABILITIES, NEUTRAL_VARIANTS } from '../src/engine/neutrals.js';
import { createTrees } from '../src/engine/trees.js';
import { createEnvironment } from '../src/render3d/environment3d.js';
import { forestCanopy } from '../src/render3d/environmentLayout.js';
import { createNeutralModel, animateNeutral } from '../src/render3d/neutralModels.js';

test('all forest creeps share their model geometry and animate their rig', () => {
  const variants = Object.keys(NEUTRAL_VARIANTS);
  assert.equal(variants.length, 15);
  for (const variant of variants) {
    const model = createNeutralModel(variant);
    const clone = createNeutralModel(variant);
    const { body, wings, trail, legs } = model.userData;
    assert.equal(body.geometry, clone.userData.body.geometry, variant);
    assert.ok(legs.length || wings.length || trail, variant);
    const initialPose = [legs[0]?.hip.rotation.z, wings[0]?.rotation.x, trail?.rotation.x];
    animateNeutral(model, 1, .6, { speed: 1, stride: Math.PI / 2, attack: 1 });
    assert.notDeepEqual([legs[0]?.hip.rotation.z, wings[0]?.rotation.x, trail?.rotation.x], initialPose, variant);
  }
  const centaur = createNeutralModel('centaurConqueror');
  const { legs, body } = centaur.userData;
  assert.equal(legs.length, 4);
  animateNeutral(centaur, 10.24, 0, { unit: { abilityReadyAt: 10 + MEDIUM_ABILITIES.warStomp.cooldown } });
  assert.ok(body.position.y > 4);
  assert.ok(legs.filter(({ front }) => front).every(({ hip }) => hip.rotation.z > .8));
});

test('all three presets keep each forest trunk in place and enable denser batches in order', () => {
  const trees = createTrees();
  for (const [team, expected] of [
    ['radiant', ['emeraldFir', 'oldOak', 'pine']], ['dire', ['ashTree', 'cinderFir', 'twistedAsh']],
  ]) {
    assert.deepEqual([...new Set(trees.filter(({ biome }) => biome === team).map(forestCanopy))].sort(), expected);
  }
  const scene = new Scene();
  const environment = createEnvironment(scene, {});
  const names = new Set(trees.map(forestCanopy));
  const visibleCount = () => {
    let count = 0;
    scene.traverseVisible((mesh) => { if (mesh.isInstancedMesh) count += mesh.count; });
    return count;
  };
  const matrices = () => {
    const pose = new Object3D();
    return scene.getObjectByName('Primary scenery').children.filter(({ name }) => names.has(name))
      .flatMap((mesh) => Array.from({ length: mesh.count }, (_, index) => {
        mesh.getMatrixAt(index, pose.matrix);
        const [x, , y] = pose.position.setFromMatrixPosition(pose.matrix).toArray();
        return [Math.round(x), Math.round(y)];
      }));
  };
  try {
    environment.update({ trees, matchTime: 0 });
    environment.setDetail(false, false);
    const low = visibleCount();
    const trunks = matrices();
    assert.deepEqual(new Set(trunks.map(String)), new Set(trees.map(({ x, y }) => [Math.round(x), Math.round(y)].toString())));
    environment.setDetail(true, false);
    const medium = visibleCount();
    assert.ok(medium > low);
    environment.setDetail(true, true);
    assert.ok(visibleCount() > medium);
    assert.deepEqual(matrices(), trunks);
    assert.ok(scene.getObjectByName('High scenery details').children.some(({ name }) => name === 'shoreLife'));
    environment.setDetail(false, false);
    assert.equal(visibleCount(), low);
  } finally { environment.release(); }
});
