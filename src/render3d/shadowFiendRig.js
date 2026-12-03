import { Bone, Float32BufferAttribute, Group, MathUtils, Mesh, Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { ITEM_EFFECT_DURATION } from '../engine/config.js';

const armMaterials = new Set(['originalBody', 'arms', 'shoulders']);
const armPivots = [[43, 123, -1], [-43, 123, -1]];
const armRestPose = { pitch: .94, spread: .22 };
const wingRoot = [0, 130, -12];
const razeSlots = { Q: 1, W: -1, E: 0 };

// The export combines both hands. Give the hands, shoulder plates and torso
// the same weight field in source space so their overlapping edges move together.
export function prepareShadowFiendRig(scene) {
  const deformable = [];
  let wings;
  scene.traverse((part) => {
    if (!part.isMesh) return;
    if (part.material.name === 'originalWings') wings = part;
    if (armMaterials.has(part.material.name)) deformable.push(part);
  });
  let wingsGroup;
  if (wings) {
    wingsGroup = new Group();
    wingsGroup.name = 'wingsGroup';
    wingsGroup.position.fromArray(wingRoot);
    scene.add(wingsGroup);
    wingsGroup.attach(wings);
  }
  if (!deformable.length) return wingsGroup;

  const root = new Bone(), torso = new Bone();
  root.name = 'fiendRoot';
  torso.name = 'fiendTorso';
  root.add(torso);
  const arms = armPivots.map((pivot, index) => {
    const bone = new Bone();
    bone.name = index === 0 ? 'leftArmPivot' : 'rightArmPivot';
    bone.position.fromArray(pivot);
    const palm = new Object3D();
    palm.name = index === 0 ? 'leftFiendPalm' : 'rightFiendPalm';
    palm.position.set(index === 0 ? 32 : -33, -70, index === 0 ? 64 : 74);
    bone.add(palm);
    torso.add(bone);
    return bone;
  });
  scene.add(root);
  scene.updateMatrixWorld(true);
  const skeleton = new Skeleton([root, torso, ...arms]);
  const point = new Vector3();
  for (const part of deformable) {
    const geometry = part.geometry.clone();
    const positions = geometry.attributes.position;
    const indices = new Uint16Array(positions.count * 4);
    const weights = new Float32Array(positions.count * 4);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
      const shoulder = MathUtils.smoothstep(Math.abs(point.x), 26, 57);
      const underarm = 1 - MathUtils.smoothstep(point.y, 108, 151);
      const reach = MathUtils.smoothstep(point.z, 24, 57) * (1 - MathUtils.smoothstep(point.y, 104, 122));
      const weight = Math.max(reach, shoulder * (.40 + .60 * underarm));
      const lowerBody = (1 - weight) * (1 - MathUtils.smoothstep(point.y, 23, 63));
      const offset = i * 4;
      indices[offset] = 1;
      indices[offset + 1] = point.x >= 0 ? 2 : 3;
      weights[offset] = 1 - weight - lowerBody;
      weights[offset + 1] = weight;
      weights[offset + 2] = lowerBody;
    }
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
    const skinned = new SkinnedMesh(geometry, part.material);
    Mesh.prototype.copy.call(skinned, part, false);
    skinned.geometry = geometry;
    skinned.frustumCulled = false;
    part.parent.add(skinned);
    skinned.bind(skeleton);
    part.removeFromParent();
    part.geometry.dispose();
  }
  return wingsGroup;
}

export function shadowFiendCast(actor, unit, time, state) {
  const cast = unit.casting;
  const spell = unit.lastSpell;
  if (spell && actor.spellTime !== spell.time) {
    actor.spellTime = spell.time;
    actor.releasedSlot = spell.slot;
    actor.releasedAt = spell.time;
    if (spell.slot === 'R') actor.wingReleasedAt = spell.time;
  }
  if (actor.sfCast && (!cast || actor.sfCast.slot !== cast.slot)) {
    const previous = actor.sfCast;
    const earliest = previous.ends - .075;
    let released;
    if (spell?.slot === previous.slot && spell.time >= earliest) {
      released = spell.time;
    } else if (previous.slot === 'R') {
      const cue = state?.itemEffects.find((effect) => effect.id === 'requiem' && effect.team === unit.team
        && effect.expiresAt - ITEM_EFFECT_DURATION >= earliest);
      if (cue) released = cue.expiresAt - ITEM_EFFECT_DURATION;
    } else if (Object.hasOwn(razeSlots, previous.slot)) {
      const x = unit.x + Math.cos(previous.angle) * previous.distance;
      const y = unit.y + Math.sin(previous.angle) * previous.distance;
      const burst = state?.razeBursts.find((p) => time - p.age >= earliest && Math.hypot(p.x - x, p.y - y) < 14);
      if (burst) released = time - burst.age;
      // The burst can be outside local sight. A new cooldown confirms release there.
      if (released === undefined && time >= earliest && unit.abilityCooldowns?.[previous.slot] > previous.cooldown) {
        released = Math.min(time, previous.ends);
      }
    }
    if (released !== undefined) {
      actor.releasedSlot = previous.slot;
      actor.releasedAt = released;
      if (previous.slot === 'R') actor.wingReleasedAt = released;
    } else if (previous.slot === 'R') {
      actor.wingReleasedAt = undefined;
      actor.wingsInterruptedAt = time;
      actor.wingsInterruptedFrom = actor.mesh.userData.rig.wingOpacity;
    }
  }
  if (!cast) actor.sfCast = null;
  else {
    if (actor.sfCast?.slot !== cast.slot) actor.sfCast = {
      slot: cast.slot, angle: cast.angle, distance: cast.distance, cooldown: unit.abilityCooldowns?.[cast.slot] ?? 0,
    };
    actor.sfCast.ends = time + cast.remaining;
  }
}

export function shadowFiendArms(rig, actor, cast, charge, impact, attack, breath, gait, sway, blend) {
  const side = cast ? razeSlots[cast.slot] : undefined;
  const strikeSide = razeSlots[actor.releasedSlot];
  const raising = MathUtils.smoothstep(charge, 0, .87);
  const wide = cast?.slot === 'R' ? MathUtils.smoothstep(charge, 0, .82) : 0;
  for (let i = 0; i < rig.arms.length; i++) {
    const arm = rig.arms[i], sign = i === 0 ? 1 : -1;
    if (!arm) continue;
    const windup = side === sign || side === 0 ? raising : 0;
    const slam = strikeSide === sign || strikeSide === 0 ? impact : 0;
    const restPitch = armRestPose.pitch + .09 * gait - sign * .17 * sway + .026 * breath;
    const restSpread = armRestPose.spread + .045 * gait - sign * .07 * sway + .012 * breath;
    const throwing = i === actor.attackHand;
    const swipe = Math.abs(attack);
    const wind = attack < 0;
    let pitch = MathUtils.lerp(restPitch, throwing ? wind ? 1.68 : -.53 : wind ? .81 : 1.25, swipe);
    pitch = MathUtils.lerp(pitch, -1.26, windup);
    pitch = MathUtils.lerp(pitch, -.44, wide);
    pitch = MathUtils.lerp(pitch, .70, slam);
    const attackSpread = throwing ? wind ? .92 : -.28 : .23;
    let spread = MathUtils.lerp(MathUtils.lerp(restSpread, attackSpread, swipe), side === 0 ? 1.08 : .82, windup);
    spread = MathUtils.lerp(spread, 1.36, wide);
    spread = MathUtils.lerp(spread, -.13, slam);
    const throwBlend = throwing && attack > .71 ? Math.max(blend, .66) : blend;
    const cross = throwing ? sign * (wind ? -.57 : .72) * swipe : -sign * swipe * .11;
    arm.rotation.x += (pitch - arm.rotation.x) * throwBlend;
    arm.rotation.y += (cross - arm.rotation.y) * throwBlend;
    arm.rotation.z += (sign * spread - arm.rotation.z) * throwBlend;
  }
}
