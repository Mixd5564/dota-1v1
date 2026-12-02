import assert from 'node:assert/strict';
import test from 'node:test';
import { animateActorModel, createActorModel } from '../src/render3d/actorModels.js';

test('the hero shares baked geometry while soul intensity and arm poses remain independent', () => {
  const light = createActorModel('hero', 'radiant');
  const dark = createActorModel('hero', 'dire');
  assert.equal(light.getObjectByName('Obsidian armor').geometry, dark.getObjectByName('Obsidian armor').geometry);
  assert.notEqual(light.getObjectByName('Faction ring').material, dark.getObjectByName('Faction ring').material);
  const { rig } = light.userData;
  animateActorModel(rig, { souls: 0 }, 1, 0, 0, 0, null, 0);
  const idle = rig.core.material.emissiveIntensity;
  animateActorModel(rig, { souls: 20 }, 1, 0.3, 0, 1, 'R', .8);
  assert.ok(rig.core.material.emissiveIntensity > idle * 3);
  assert.equal(rig.motes.material.uniforms.charge.value, .8);
  assert.ok(rig.arms.some(({ shoulder }) => Math.abs(shoulder.rotation.z) > .3));
  animateActorModel(rig, { souls: 25, modifiers: { feast: {} } }, 1, 0, 0, 0, null, 0);
  assert.equal(rig.motes.material.uniforms.charge.value, 1);
  assert.equal(rig.eyes.material.emissive.getHex(), 0xffbc53);
});

test('courier factions have distinct rig geometry and a parcel tracks public and private cargo state', () => {
  const light = createActorModel('courier', 'radiant').userData.rig;
  const dark = createActorModel('courier', 'dire').userData.rig;
  assert.equal(light.legs.length, 4);
  assert.equal(light.wings.length, 2);
  assert.equal(dark.wings.length, 2);
  animateActorModel(light, { cargo: [{ id: 'boots' }] }, 1, 1, 1);
  animateActorModel(dark, { carryingCargo: true }, 1, 1, 1);
  assert.ok(light.cargo.visible && dark.cargo.visible);
  assert.notEqual(dark.wings[0].rotation.x, 0);
  animateActorModel(light, { cargo: [] }, 1, 0, 0);
  assert.equal(light.cargo.visible, false);
});
