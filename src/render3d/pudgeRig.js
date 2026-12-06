import { Euler, Float32BufferAttribute, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { PUDGE_SPELLS } from '../engine/heroes/pudge.js';

const joints = {
  pelvis: 'root_01', waist: 'spine1_02', back: 'spine2_03', chest: 'spine3_04',
  neck: 'neck1_019', head: 'head_020', jaw: 'jaw0_0_021', belly: 'stomach1_0_037',
  leftCollar: 'clavicle_L_026', leftArm: 'bicep_L_027', leftElbow: 'elbow_L_028', leftHand: 'wrist_L_029',
  rightCollar: 'clavicle_R_05', rightArm: 'bicep_R_06', rightElbow: 'elbow_R_07', rightHand: 'wrist_R_08',
  leftThigh: 'thigh_L_038', leftKnee: 'knee_L_039', leftFoot: 'ankle_L_040',
  rightThigh: 'thigh_R_042', rightKnee: 'knee_R_043', rightFoot: 'ankle_R_044',
  apronLeft: 'apron_R1C1_060', apronRight: 'apron_R1C0_056', apronTie: 'apron_tie_0_052',
};
const hookMesh = 'Object_24', cleaverMesh = 'Object_26';
// In the export both weapons have grip points offset from the native wrist joints.
const weaponGrips = {
  right: { joint: 'weapon_rt_1_09', grip: [-13.5, -140, -20.5], palm: [-22, -2, 0] },
  left: { joint: 'weapon_lf_2_032', grip: [107, 31, 32], palm: [22, 2, 0],
    from: [-.44, -.86, -.18], to: [.58, -.78, .23] },
};
const close = (a, b) => Math.abs(a - b) < 1e-5;
const sameMatrix = (a, b) => a.elements.every((value, i) => close(value, b.elements[i]));

export function isPudgeWeapon(mesh) {
  return mesh.name === hookMesh || mesh.name === cleaverMesh;
}

export function preparePudgeSkin(scene) {
  const skins = [];
  scene.traverse((part) => { if (part.isSkinnedMesh) skins.push(part); });
  if (!skins.length || !scene.getObjectByName(joints.rightHand) || !scene.getObjectByName(hookMesh)) return false;
  const reference = skins[0];
  const { skeleton } = reference;
  const inverse = new Matrix4(), actual = new Matrix4();
  const point = new Vector3();
  reference.userData.pudgeSharedSkin = true;
  for (const part of skins.slice(1)) {
    const source = part.skeleton;
    if (source.bones.length !== skeleton.bones.length || !sameMatrix(part.bindMatrix, reference.bindMatrix)
      || !source.bones.every((bone, i) => bone === skeleton.bones[i])) continue;
    // Each exported skin folds its own position dequantization into the inverse binds.
    // Move that affine transform onto the positions so compatible chunks share one bone texture.
    const transform = skeleton.boneInverses[0].clone().invert().multiply(source.boneInverses[0]);
    const scale = transform.elements[0];
    point.setFromMatrixPosition(transform);
    if (scale <= 0 || !sameMatrix(actual.makeScale(scale, scale, scale).setPosition(point), transform)
      || !source.boneInverses.every((matrix, i) => sameMatrix(
        inverse.copy(skeleton.boneInverses[i]).invert().multiply(matrix), transform,
      ))) continue;
    const geometry = part.geometry.clone();
    const sourcePositions = part.geometry.attributes.position;
    const positions = new Float32Array(sourcePositions.count * 3);
    for (let i = 0; i < sourcePositions.count; i++) {
      point.fromBufferAttribute(sourcePositions, i).applyMatrix4(transform).toArray(positions, i * 3);
    }
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.boundingBox = geometry.boundingSphere = null;
    part.geometry = geometry;
    part.skeleton = skeleton;
    part.userData.pudgeSharedSkin = true;
  }
  return true;
}

export function createPudgeRig(model) {
  model.updateMatrixWorld(true);
  const bones = {};
  for (const [role, name] of Object.entries(joints)) {
    const bone = model.getObjectByName(name);
    if (!bone?.isBone) continue;
    const basis = bone.getWorldQuaternion(new Quaternion());
    bones[role] = {
      bone, basis, inverse: basis.clone().invert(), rest: bone.quaternion.clone(),
    };
  }
  for (const { joint, grip, palm, from, to } of Object.values(weaponGrips)) {
    const weapon = model.getObjectByName(joint);
    if (!weapon) continue;
    weapon.position.sub(new Vector3(...grip));
    if (from && to) {
      const swing = new Quaternion().setFromUnitVectors(new Vector3(...from).normalize(), new Vector3(...to).normalize());
      weapon.position.applyQuaternion(swing);
      weapon.quaternion.premultiply(swing);
    }
    weapon.position.add(new Vector3(...palm));
  }
  const hookHand = new Object3D();
  hookHand.name = 'Meat Hook grip';
  hookHand.position.fromArray(weaponGrips.right.palm);
  bones.rightHand?.bone.add(hookHand);
  return {
    bones,
    hookHand,
    heldHook: model.getObjectByName(hookMesh),
    angles: new Euler(0, 0, 0, 'YXZ'),
    rotation: new Quaternion(),
    target: new Quaternion(),
  };
}

const smooth = MathUtils.smoothstep;

export function animatePudgeRig(rig, actor, unit, time, dt, travel, attack, cycloneLift) {
  const { flight, pose, pudgeSkin: skin } = rig;
  const { bones, angles, rotation, target } = skin;
  const mods = unit.modifiers;
  const breath = Math.sin(time * 2.9);
  if (skin.heldHook) skin.heldHook.visible = !unit.hookInFlight;
  if (rig.statusGlow) {
    const guard = mods.fleshHeap ? .68 + .32 * breath : 0;
    rig.statusGlow.value.setRGB(.035 * guard + .035 * Number(Boolean(mods.haste)),
      .059 * guard + .028 * Number(Boolean(mods.regen)) + .014 * Number(Boolean(mods.dd)),
      .043 * guard + .051 * Number(Boolean(mods.dd || mods.arcane)));
  }
  if (time === actor.time) return;
  const bind = actor.time === undefined;
  const blend = bind ? 1 : 1 - Math.exp(-dt * 22);
  function turn(joint, pitch = 0, yaw = 0, roll = 0) {
    if (!joint) return;
    rotation.setFromEuler(angles.set(roll, yaw, pitch));
    target.copy(joint.rest).multiply(joint.inverse).multiply(rotation).multiply(joint.basis);
    joint.bone.quaternion.slerp(target, blend);
  }

  const cast = unit.casting;
  const charge = cast?.castPoint > 0 ? MathUtils.clamp(1 - cast.remaining / cast.castPoint, 0, 1) : 0;
  const channel = cast?.kind === 'dismember';
  const fear = Boolean(mods.fear);
  const rot = mods.rot ? 1 : 0;
  const stride = actor.stride = ((actor.stride ?? 0) + travel * (fear ? .106 : .078)) % (Math.PI * 2);
  const moving = dt ? smooth(travel / dt, 3, 140) : 0;
  actor.gait ??= 0;
  actor.gait += (moving - actor.gait) * (1 - Math.exp(-dt * 13));
  const gait = actor.gait;
  const strideSwing = Math.sin(stride) * gait;
  const sway = Math.cos(stride) * gait;
  const cut = Math.max(0, attack), draw = Math.max(0, -attack);
  const left = actor.attackHand !== 1 || unit.hookInFlight;
  const cleave = left ? cut : 0, windup = left ? draw : 0;
  const sweep = left ? 0 : cut, pullback = left ? 0 : draw;
  const hookAge = time - (unit.hookLaunchedAt ?? -Infinity);
  const preparation = time - (unit.hookPreparingAt ?? -Infinity);
  const drawingHook = smooth(preparation, 0, .17) * (1 - smooth(preparation, .27, .38));
  const hookWindup = Math.max(drawingHook, smooth(hookAge, -.023, .034) * (1 - smooth(hookAge, .034, .110)));
  const throwPulse = smooth(hookAge, .032, .105) * (1 - smooth(hookAge, .14, .40));
  const heapAge = mods.fleshHeap ? mods.fleshHeap.duration - mods.fleshHeap.remaining : 1;
  const brace = smooth(heapAge, -.035, .075) * (1 - smooth(heapAge, .10, .36));
  const channelAge = channel ? cast.castPoint - cast.remaining : 0;
  const tick = PUDGE_SPELLS.dismember.tick;
  const tickAge = channel ? (cast.elapsed ?? channelAge % tick) : 0;
  const strikeNumber = Math.round((channelAge - tickAge) / tick);
  const followThrough = strikeNumber > 0 ? 1 - smooth(tickAge, 0, .26) : 0;
  const nextSwing = smooth(tickAge, .24, tick);
  const rhythm = channel ? (strikeNumber % 2 ? 1 : -1) * (followThrough - nextSwing) : 0;
  const bite = channel ? .53 + .47 * Math.abs(rhythm) : 0;
  flight.position.y = cycloneLift;
  flight.rotation.y = mods.cyclone ? time * 8 : 0;
  pose.position.y = rig.height * .33 + gait * (1.3 - .9 * Math.cos(stride * 2));
  const twist = -.14 * sway + .48 * windup - .64 * cleave - .52 * pullback + .75 * sweep
    - .55 * hookWindup + .53 * throwPulse + .2 * rhythm;
  turn(bones.pelvis, -.055, .11 * sway, -.14 * sway);
  turn(bones.waist, -.09 - .09 * rot + .023 * breath, .29 * twist, .044 * sway);
  turn(bones.back, -.042 - .052 * gait, .27 * twist, .057 * sway);
  turn(bones.chest, -.06 * cleave - .10 * bite + .19 * brace + .027 * breath, .55 * twist, .043 * sway);
  turn(bones.belly, .032 * breath - .083 * brace, 0, .105 * sway);
  turn(bones.neck, .032 + .08 * rot - .11 * bite, -.18 * twist);
  turn(bones.head, .029 * breath - .17 * bite - .06 * throwPulse, -.20 * twist, .044 * sway);
  turn(bones.jaw, -.25 * bite);

  turn(bones.leftCollar, .16 * windup - .13 * cleave + .11 * brace, .12 * windup, -.047 * sway);
  turn(bones.rightCollar, .10 * hookWindup + .13 * brace, .22 * hookWindup - .27 * throwPulse, -.047 * sway);
  turn(bones.leftArm, -.26 * strideSwing + 1.13 * windup - 1.02 * cleave - bite * (.61 + rhythm * .45) - .17 * sweep,
    .27 * windup - .47 * cleave, -.62 + .59 * windup + .21 * cleave - .17 * bite + .018 * breath);
  turn(bones.rightArm, .26 * strideSwing - .60 * pullback + .61 * sweep - .67 * hookWindup + 1.47 * throwPulse
    + bite * (.28 - rhythm * .62),
    -.44 * pullback + 1.12 * sweep + .32 * hookWindup - .45 * throwPulse,
    .61 - .46 * pullback + .19 * sweep + .4 * hookWindup - .39 * throwPulse + .22 * bite - .018 * breath);
  turn(bones.leftElbow, .32 - .19 * cleave + .37 * windup + .23 * bite);
  turn(bones.rightElbow, .38 + .29 * pullback - .18 * sweep + .47 * hookWindup - .23 * throwPulse + .42 * bite);
  turn(bones.leftHand, .13 * windup - .21 * cleave - .11 * bite, 0, -.09);
  turn(bones.rightHand, .16 * throwPulse, -.13 * hookWindup, .035 + .16 * throwPulse);

  for (const sign of [-1, 1]) {
    const step = sign * strideSwing;
    const knee = Math.max(0, sign * sway) * .38;
    const isLeft = sign === 1;
    turn(isLeft ? bones.leftThigh : bones.rightThigh, .10 + .49 * step + knee * .38, 0, .09 * sway);
    turn(isLeft ? bones.leftKnee : bones.rightKnee, -.12 - knee);
    turn(isLeft ? bones.leftFoot : bones.rightFoot, .075 - .35 * step + knee * .75);
  }
  turn(bones.apronLeft, .16 * strideSwing + .04 * breath);
  turn(bones.apronRight, -.19 * strideSwing + .04 * breath);
  turn(bones.apronTie, .13 * strideSwing, 0, .17 * sway);
}
