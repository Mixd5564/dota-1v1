import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, PointLight, Scene, Texture } from 'three';
import {
  createGlbHeroLoader, disposeGlbHero, fadeGlbHero, GLB_HERO_CONFIG, preloadHeroModel,
  setGlbHeroShadows, tintGlbHero,
} from '../src/render3d/glbHeroLoader.js';
import { model } from '../src/render3d/models3d.js';
import { animateActor } from '../src/render3d/animations3d.js';
import { createShadowrazeVfx } from '../src/render3d/razeVfx.js';
import { ITEM_EFFECT_DURATION } from '../src/engine/config.js';

test('GLB preload shares template geometry and textures while isolating visual state', async () => {
  const scene = new Group();
  const geometry = new BoxGeometry(12, 72, 16);
  const map = new Texture();
  const part = new Mesh(geometry, new MeshStandardMaterial({ map, metalness: 1 }));
  part.position.set(45, 50, 20);
  scene.add(part);
  const particles = new Mesh(geometry, new MeshStandardMaterial({ name: 'mat_particles' }));
  particles.position.y = 600;
  scene.add(particles);
  let loads = 0;
  const loader = createGlbHeroLoader(GLB_HERO_CONFIG, async () => {
    loads++;
    return { scene };
  });
  const pending = loader.preloadHeroModel('shadow_fiend');
  assert.equal(loader.preloadHeroModel('shadow_fiend'), pending);
  await pending;
  assert.equal(loads, 1);
  const a = loader.instantiateHeroModel('shadow_fiend', 'radiant').userData.rig;
  const b = loader.instantiateHeroModel('shadow_fiend', 'dire').userData.rig;
  assert.equal(a.meshes.length, 1);
  assert.equal(a.meshes[0].geometry, geometry);
  const first = a.meshes[0].material, second = b.meshes[0].material;
  assert.notEqual(first, second);
  assert.equal(first.map, map);
  assert.equal(second.map, map);
  assert.equal(first.metalness, .38);
  const box = new Box3().setFromObject(a.flight, true);
  const { groundOffset, targetHeight } = GLB_HERO_CONFIG.shadow_fiend;
  assert.ok(Math.abs(box.min.y - groundOffset) < 1e-8);
  assert.ok(Math.abs(box.max.y - groundOffset - targetHeight) < 1e-8);
  assert.ok(Math.abs(box.max.x + box.min.x) < 1e-8);
  assert.ok(Math.abs(box.max.z + box.min.z) < 1e-8);
  setGlbHeroShadows(a, { shadows: 1024, preset: 'high' });
  assert.equal(a.meshes[0].castShadow, true);
  const before = second.color.clone();
  tintGlbHero(a, new Color(0xff4020), .7, 1);
  fadeGlbHero(a, .5);
  assert.equal(first.transparent, true);
  assert.ok(first.opacity < .5);
  assert.equal(second.transparent, false);
  assert.equal(second.opacity, 1);
  assert.ok(second.color.equals(before));
  assert.equal(a.meshes[0].castShadow, false);
  let disposed = 0;
  first.addEventListener('dispose', () => disposed++);
  geometry.addEventListener('dispose', () => assert.fail('Shared geometry was disposed'));
  map.addEventListener('dispose', () => assert.fail('Shared texture was disposed'));
  disposeGlbHero(a);
  assert.equal(disposed, 1);
  assert.equal(loader.instantiateHeroModel('shadow_fiend', 'radiant').userData.rig.meshes[0].geometry, geometry);
});

test('unavailable and disabled assets leave a quiet procedural fallback', async () => {
  let attempts = 0;
  const loader = createGlbHeroLoader({
    ...GLB_HERO_CONFIG, disabled: { path: '/disabled.glb', enabled: false },
  }, async () => { attempts++; throw new Error('offline'); });
  assert.equal(await loader.preloadHeroModel('pudge'), null);
  assert.equal(await loader.preloadHeroModel('disabled'), null);
  assert.equal(await loader.preloadHeroModel('shadow_fiend'), null);
  assert.equal(await loader.preloadHeroModel('shadow_fiend'), null);
  assert.equal(attempts, 1);
  assert.equal(loader.instantiateHeroModel('shadow_fiend', 'radiant'), null);
  assert.equal(await preloadHeroModel('shadow_fiend'), null);
  assert.ok(model({ team: 'radiant', heroId: 'shadow_fiend' }, 'hero').userData.rig.core);
});

test('Shadow Fiend excludes wings from body normalization and animates each mirror independently', async () => {
  const scene = new Group();
  function part(name, width, height, y) {
    const mesh = new Mesh(new BoxGeometry(width, height, 30), new MeshStandardMaterial({ name }));
    mesh.position.y = y;
    scene.add(mesh);
  }
  part('originalBody', 76, 158, 82);
  part('arms', 158, 65, 103);
  part('originalWings', 350, 258, 230);
  const loader = createGlbHeroLoader(GLB_HERO_CONFIG, async () => ({ scene }));
  await loader.preloadHeroModel('shadow_fiend');
  const mesh = loader.instantiateHeroModel('shadow_fiend', 'radiant');
  const rig = mesh.userData.rig;
  const mirror = loader.instantiateHeroModel('shadow_fiend', 'dire').userData.rig;
  assert.equal(rig.wings.visible, false);
  mesh.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(rig.meshes.find((part) => part.material.name === 'originalBody'), true);
  assert.ok(Math.abs(bounds.max.y - bounds.min.y - GLB_HERO_CONFIG.shadow_fiend.targetHeight) < 1e-5);
  assert.notEqual(rig.arms[0], mirror.arms[0]);
  const arms = rig.meshes.find((part) => part.material.name === 'arms');
  assert.ok(arms.isSkinnedMesh && arms.skeleton.bones.includes(rig.arms[0]));
  assert.equal(arms.geometry, mirror.meshes.find((part) => part.material.name === 'arms').geometry);

  const actor = { mesh };
  const unit = { team: 'radiant', x: 0, y: 0, angle: 0, modifiers: {}, abilityCooldowns: {} };
  const state = { itemEffects: [], razeBursts: [] };
  function frame(time, slot, remaining = .06, castPoint = .55) {
    unit.casting = slot ? { slot, remaining, castPoint, angle: 0, distance: 105 } : null;
    animateActor(actor, unit, time, 0, state);
  }
  frame(0);
  assert.ok(rig.arms.every((bone) => bone.rotation.x > .85));
  assert.ok(rig.arms[0].rotation.z > 0 && rig.arms[1].rotation.z < 0);
  frame(1, 'Q');
  assert.ok(rig.arms[0].rotation.x < -1 && rig.arms[1].rotation.x > .85);
  state.razeBursts.push({ x: 105, y: 0, age: .01 });
  frame(1.07);
  assert.ok(rig.arms[0].rotation.x > 0);
  state.razeBursts.length = 0;
  frame(2, 'W');
  assert.ok(rig.arms[0].rotation.x > .85 && rig.arms[1].rotation.x < -1);
  frame(2.07);
  assert.equal(actor.releasedSlot, 'Q');
  frame(2.4);
  assert.ok(rig.arms.every((bone) => bone.rotation.x > .85));
  frame(3, 'E');
  assert.ok(rig.arms.every((bone) => bone.rotation.x < -1));
  assert.equal(rig.wings.visible, false);

  frame(4, 'R', .06, 1.67);
  assert.equal(rig.wingOpacity, 1);
  frame(4.04);
  frame(4.25);
  assert.ok(rig.wingOpacity > 0 && rig.wingOpacity < 1);
  frame(4.40);
  assert.equal(rig.wings.visible, false);
  frame(5, 'R', .06, 1.67);
  state.itemEffects.push({ id: 'requiem', team: 'dire', expiresAt: 5.06 + ITEM_EFFECT_DURATION });
  state.itemEffects.push({ id: 'requiem', team: 'radiant', expiresAt: 5.06 + ITEM_EFFECT_DURATION });
  frame(5.07);
  frame(6.6);
  assert.ok(rig.wingOpacity > 0);
  assert.equal(mirror.wings.visible, false);
  frame(7.06);
  assert.equal(rig.wings.visible, false);

  const stride = [];
  for (let i = 1; i <= 36; i++) {
    unit.x += 3;
    frame(7.06 + i / 60);
    const [left, right] = rig.arms.map((arm) => arm.rotation.x);
    assert.ok(left > .78 && right > .78);
    stride.push([left - right, rig.pose.rotation.y]);
  }
  assert.ok(stride.some(([swing, yaw]) => swing < -.2 && yaw < -.15));
  assert.ok(stride.some(([swing, yaw]) => swing > .2 && yaw > .15));
  unit.x += 600;
  unit.teleportSequence = 1;
  frame(7.76);
  frame(7.86);
  frame(7.96);
  assert.ok(rig.arms.every((bone) => Math.abs(bone.rotation.x - .94) < .06));
});

test('Shadowraze retains its pooled crater and smoke after the engine burst expires', () => {
  const scene = new Scene();
  const draw = createShadowrazeVfx(scene);
  const flash = new PointLight();
  const cloud = scene.children.find((part) => part.isInstancedMesh);
  const meshCount = scene.children.length;
  const visible = () => true;
  const burst = { x: 0, y: 0, radius: 80, age: .15 };
  draw({ matchTime: 1.15, razeBursts: [burst] }, visible, visible, 4, flash);
  assert.equal(scene.children.filter((part) => part.visible && !part.isInstancedMesh).length, 2);
  assert.equal(cloud.count, 0);
  draw({ matchTime: 2.08, razeBursts: [] }, visible, visible, 4, flash);
  assert.equal(scene.children.filter((part) => part.visible && !part.isInstancedMesh).length, 1);
  assert.equal(cloud.count, 4);
  draw({ matchTime: 2.36, razeBursts: [] }, visible, visible, 4, flash);
  assert.equal(cloud.count, 0);
  assert.ok(scene.children.every((part) => part.isInstancedMesh || !part.visible));
  assert.equal(scene.children.length, meshCount);
});
