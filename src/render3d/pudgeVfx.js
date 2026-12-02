import * as T from 'three';
import { isPudge } from '../engine/heroes/pudge.js';
import { isPointVisible } from '../engine/vision.js';
import { VISUAL_DURATION } from '../engine/visualEvents.js';
import { terrainHeight } from './coords.js';
import { createHookGeometry, pudgeHookMaterial } from './pudgeModel.js';

const linkCap = 60;
const puffCap = 16;
const sporeCap = 32;
const flashCap = 24;
const TAU = Math.PI * 2;
const choices = { high: [60, 16, 32], medium: [44, 12, 21], low: [28, 7, 11] };

export function createPudgeVfx(scene) {
  const pose = new T.Object3D();
  const start = new T.Vector3(), end = new T.Vector3(), delta = new T.Vector3();
  const xAxis = new T.Vector3(1, 0, 0);
  const facing = new T.Quaternion();
  const steel = new T.MeshStandardMaterial({ color: 0x9ca9a8, metalness: .48, roughness: .46 });
  const linkShape = new T.TorusGeometry(1, .17, 4, 9);
  const hookShape = createHookGeometry();
  const fogMaterial = new T.MeshBasicMaterial({ color: 0x779723, transparent: true, opacity: .14, depthWrite: false });
  const sporeMaterial = new T.MeshBasicMaterial({ color: 0xa6c83c, transparent: true, opacity: .65, depthWrite: false });
  const puffShape = new T.IcosahedronGeometry(1, 1);
  const moteShape = new T.IcosahedronGeometry(1, 0);
  const glow = (color, opacity) => new T.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
  });
  const ringShape = new T.RingGeometry(.978, 1, 64).rotateX(-Math.PI / 2);
  const heapShape = new T.IcosahedronGeometry(1, 1);
  const heapMaterial = glow(0xd34b72, .36);
  heapMaterial.wireframe = true;
  const ringMaterial = glow(0xb7ee50, .72);

  function pool(geometry, material, count) {
    const mesh = new T.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }
  function mesh(geometry, material) {
    const part = new T.Mesh(geometry, material);
    part.visible = false;
    scene.add(part);
    return part;
  }
  const hooks = Array.from({ length: 2 }, () => ({
    chain: pool(linkShape, steel, linkCap),
    head: mesh(hookShape, pudgeHookMaterial),
  }));
  const auras = Array.from({ length: 2 }, () => ({
    puffs: pool(puffShape, fogMaterial, puffCap), spores: pool(moteShape, sporeMaterial, sporeCap),
    ring: mesh(ringShape, ringMaterial), heap: mesh(heapShape, heapMaterial),
  }));
  const red = pool(moteShape, glow(0xf34b61, .8), flashCap);
  const blue = pool(moteShape, glow(0x67aefe, .78), flashCap);
  const gold = pool(moteShape, glow(0xffcd6b, .8), flashCap);
  const heal = pool(moteShape, glow(0xa6dc60, .8), flashCap);

  function put(batch, x, y, z, width, height, depth, angle = 0) {
    if (batch.count >= batch.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(0, angle, angle * .35);
    pose.scale.set(width, height, depth);
    pose.updateMatrix();
    batch.setMatrixAt(batch.count++, pose.matrix);
  }

  function drawHook(slot, hook, state, actors, maxLinks) {
    const hero = state.entities[hook.casterId];
    const hand = hero && actors?.get(hero)?.mesh.userData.rig?.hookHand;
    if (hand) hand.getWorldPosition(start);
    else start.set(hook.originX, terrainHeight(hook.originX, hook.originY) + 32, hook.originY);
    const target = state.entities[hook.targetId];
    const capturedRune = hook.runeId && state.runes.find((rune) => rune?.id === hook.runeId);
    const attached = actors?.has(target) ? target : capturedRune
      && isPointVisible(state, state.hero.team, capturedRune.x, capturedRune.y) ? capturedRune : hook;
    end.set(attached.x, terrainHeight(attached.x, attached.y) + 24, attached.y);
    delta.copy(end).sub(start);
    const distance = delta.length();
    slot.head.visible = true;
    slot.head.position.copy(end);
    slot.head.rotation.set(Math.sin(state.matchTime * 16) * .25, -hook.angle + (hook.returning ? Math.PI : 0), .12);
    if (distance < .5) return;
    const length = Math.min(maxLinks, Math.max(1, Math.ceil(distance / 14)));
    const spacing = distance / length;
    facing.setFromUnitVectors(xAxis, delta.normalize());
    for (let i = 0; i < length; i++) {
      pose.position.copy(start).lerp(end, (i + .5) / length);
      pose.position.y -= Math.sin((i + .5) / length * Math.PI) * Math.min(7, distance * .016);
      pose.quaternion.copy(facing);
      pose.rotateX(i % 2 ? Math.PI / 2 : 0);
      pose.scale.set(Math.max(4, spacing * .63), 3.2, 3.6);
      pose.updateMatrix();
      slot.chain.setMatrixAt(slot.chain.count++, pose.matrix);
    }
    slot.chain.instanceMatrix.needsUpdate = true;
  }

  function drawAura(slot, unit, time, puffs, spores) {
    const y = terrainHeight(unit.x, unit.y);
    const { rot, fleshHeap } = unit.modifiers;
    if (fleshHeap) {
      slot.heap.visible = true;
      slot.heap.position.set(unit.x, y + 44, unit.y);
      const throb = 1 + .055 * Math.sin(time * 9);
      slot.heap.scale.set(35 * throb, 43 * throb, 35 * throb);
      slot.heap.rotation.y = time * .53;
    }
    if (!rot) return;
    const radius = rot.radius;
    slot.ring.visible = true;
    slot.ring.position.set(unit.x, y + 2.8, unit.y);
    slot.ring.scale.setScalar(radius);
    for (let i = 0; i < puffs; i++) {
      const phase = ((time * .47 + i * .213) % 1 + 1) % 1;
      const angle = i * 2.399 + time * .36;
      const r = radius * (.26 + .48 * ((i * .618) % 1));
      const x = unit.x + Math.cos(angle) * r, z = unit.y + Math.sin(angle) * r;
      const size = radius * (.14 + phase * .11);
      put(slot.puffs, x, terrainHeight(x, z) + 12 + phase * 39, z, size, size * .72, size, angle);
    }
    for (let i = 0; i < spores; i++) {
      const angle = TAU * i / spores - time * .6;
      const phase = ((time * .7 + i * .343) % 1 + 1) % 1;
      const x = unit.x + Math.cos(angle) * radius * (.22 + phase * .67);
      const z = unit.y + Math.sin(angle) * radius * (.22 + phase * .67);
      put(slot.spores, x, terrainHeight(x, z) + 4 + phase * 62, z, 2.1, 3.1, 2.1, angle);
    }
    slot.puffs.instanceMatrix.needsUpdate = slot.spores.instanceMatrix.needsUpdate = true;
  }

  function clear() {
    for (const { chain, head } of hooks) { chain.count = 0; head.visible = false; }
    for (const { puffs, spores, ring, heap } of auras) {
      puffs.count = spores.count = 0;
      ring.visible = heap.visible = false;
    }
    red.count = blue.count = gold.count = heal.count = 0;
  }

  function draw(state, live, actors, preset, sample = false) {
    clear();
    const [maxLinks, puffs, spores] = choices[preset] ?? choices.medium;
    let active = 0;
    for (const hook of state.hooks ?? []) {
      if (active >= hooks.length) break;
      if (!sample && hook.team !== state.hero.team && !isPointVisible(state, state.hero.team, hook.x, hook.y)) continue;
      drawHook(hooks[active++], hook, state, actors, maxLinks);
    }
    active = 0;
    for (const unit of live) if (isPudge(unit) && (unit.modifiers.rot || unit.modifiers.fleshHeap) && active < auras.length)
      drawAura(auras[active++], unit, state.matchTime, puffs, spores);
    for (const cue of state.itemEffects) {
      if (!['hook_hit', 'hook_rune', 'dismember_hit'].includes(cue.id)
        || (!sample && !isPointVisible(state, state.hero.team, cue.x, cue.y))) continue;
      const life = Math.max(0, 1 - (cue.expiresAt - state.matchTime) / VISUAL_DURATION[cue.id]);
      const floor = terrainHeight(cue.x, cue.y) + 31;
      for (let i = 0; i < (preset === 'low' ? 4 : 8); i++) {
        const angle = i * 2.399 + life * 1.7;
        const r = 6 + life * (24 + i * 4);
        const color = cue.id === 'hook_rune' ? (i % 2 ? gold : blue) : red;
        put(color, cue.x + Math.cos(angle) * r, floor + Math.sin(angle * 2) * r, cue.y + Math.sin(angle) * r,
          4 - 2 * life, 6 - 4 * life, 3, angle);
        if (cue.id === 'dismember_hit') {
          const phase = Math.min(1, life + i * .04);
          put(heal, T.MathUtils.lerp(cue.x, cue.endX, phase), floor + Math.sin(phase * Math.PI) * 17,
            T.MathUtils.lerp(cue.y, cue.endY, phase), 2.9, 2.9, 2.9, angle);
        }
      }
    }
    for (const batch of [red, blue, gold, heal]) if (batch.count) batch.instanceMatrix.needsUpdate = true;
  }
  return { draw, clear };
}
