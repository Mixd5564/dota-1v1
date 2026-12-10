import { MathUtils } from 'three';
import { getAttackPoint, getFrostAttackTimeFactor } from '../engine/attributes.js';
import { animateActorModel, HERO_MODEL_SCALE } from './actorModels.js';
import { isCourierFlying } from '../engine/courier.js';
import { animatePudge } from './pudgeModel.js';
import { animateNeutral } from './neutralModels.js';
import { animatePudgeRig } from './pudgeRig.js';
import { setGlbWingProgress } from './glbHeroLoader.js';
import { shadowFiendArms, shadowFiendCast } from './shadowFiendRig.js';

export function attackPose(unit) {
  const attackPoint = getAttackPoint(unit);
  if (unit.windupRemaining != null && attackPoint > 0)
    return -(1 - Math.max(0, unit.windupRemaining) / attackPoint);
  const age = unit.attackCooldown * getFrostAttackTimeFactor(unit) - unit.cooldownRemaining;
  return age >= 0 && age < .13 ? 1 - age / .13 : 0;
}

export function alternatingAttack(actor, unit, time, progress) {
  if (unit.nextAttackHand !== undefined) {
    actor.attackReleasedAt = unit.lastAttack?.time;
    actor.attackHand = unit.hookInFlight ? 0
      : progress < 0 ? unit.nextAttackHand : (unit.lastAttack?.hand ?? unit.nextAttackHand);
    return progress < 0 ? progress : MathUtils.clamp(1 - (time - (actor.attackReleasedAt ?? -Infinity)) / .27, 0, 1);
  }
  const readySide = unit.hookInFlight ? 0 : (actor.nextAttackHand ?? 0);
  if (progress < 0 && !(actor.lastAttackProgress < 0)) actor.attackHand = readySide;
  if (progress > 0 && (!(actor.lastAttackProgress > 0) || progress > actor.lastAttackProgress + .4)) {
    actor.attackHand = unit.hookInFlight ? 0 : actor.lastAttackProgress < 0 ? actor.attackHand : readySide;
    actor.nextAttackHand = 1 - actor.attackHand;
    actor.attackReleasedAt = time - (1 - progress) * .13;
  }
  if (unit.hookInFlight) actor.attackHand = 0;
  actor.lastAttackProgress = progress;
  return progress < 0 ? progress : MathUtils.clamp(1 - (time - (actor.attackReleasedAt ?? -Infinity)) / .27, 0, 1);
}

function animateGlb(actor, rig, unit, time, distance, turn, dt, attack, cycloneLift, state) {
  const cast = unit.casting;
  const charge = cast?.castPoint > 0 ? Math.max(0, Math.min(1, 1 - cast.remaining / cast.castPoint)) : 0;
  shadowFiendCast(actor, unit, time, state);
  const impact = Math.max(0, 1 - (time - (actor.releasedAt ?? -Infinity)) * 6);
  const requiem = cast?.slot === 'R';
  const raze = cast && 'QWE'.includes(cast.slot) && cast.kind !== 'dismember';
  const fear = Boolean(unit.modifiers.fear);
  const quick = unit.modifiers.feast || unit.modifiers.haste;
  const rhythm = time * (fear ? 12 : quick ? 7 : 3.8);
  const breath = Math.sin(time * 2.6);
  // Advance by world distance so slows and haste change the cadence without resetting the stride.
  actor.stride = ((actor.stride ?? 0) + distance * .061) % (2 * Math.PI);
  const moving = dt > 0 ? MathUtils.smoothstep(distance / dt, 4, 154) : 0;
  actor.gait ??= 0;
  actor.gait += (moving - actor.gait) * (1 - Math.exp(-dt * 11));
  const gait = actor.gait * (cast ? .25 : 1 - .72 * Math.max(Math.abs(attack), impact));
  const sway = Math.sin(actor.stride) * gait;
  const bob = 1.5 * breath + 2.9 * Math.sin(2 * actor.stride) * actor.gait;
  const lean = -.035 - gait * (fear ? .23 : .15) - .24 * attack - .55 * impact
    + (requiem ? charge * .37 : raze ? Math.sin(charge * Math.PI) * .32 : 0);
  const blend = actor.time === undefined ? 1 : 1 - Math.exp(-dt * 32);
  if (rig.wings) {
    const opened = requiem ? MathUtils.smoothstep(charge, 0, .74)
      : actor.wingReleasedAt !== undefined ? 1 - MathUtils.smoothstep(time - actor.wingReleasedAt, .36, 2)
        : (actor.wingsInterruptedFrom ?? 0) * (1 - MathUtils.smoothstep(time - (actor.wingsInterruptedAt ?? -Infinity), 0, .35));
    setGlbWingProgress(rig, opened);
  }
  shadowFiendArms(rig, actor, cast, charge, impact, attack, breath, gait, sway, blend);
  const { flight, pose } = rig;
  const lift = bob + (requiem ? charge * 26 + Math.sin(time * 52) * charge * 2.4
    : raze ? Math.sin(charge * Math.PI) * 9 : 0) - impact * (actor.releasedSlot === 'R' ? 2 : 3);
  actor.bodyLift ??= lift;
  actor.bodyLift += (lift - actor.bodyLift) * blend;
  flight.position.y = actor.bodyLift + cycloneLift;
  flight.rotation.y = unit.modifiers.cyclone ? time * 8 : 0;
  pose.position.x = Math.max(0, attack) * 7.5 + impact * 7.2;
  pose.rotation.z += (lean - pose.rotation.z) * blend;
  const bank = MathUtils.clamp(Math.sin(turn) * 2.3, -.15, .15) + .11 * sway + .023 * breath;
  pose.rotation.x += (bank - pose.rotation.x) * blend;
  const castTwist = cast?.slot === 'Q' ? -.32 * charge : cast?.slot === 'W' ? .32 * charge : 0;
  const attackTwist = (actor.attackHand === 1 ? -1 : 1) * (attack < 0 ? -.57 * attack : -.65 * attack);
  pose.rotation.y += (-.24 * sway + attackTwist + castTwist - pose.rotation.y) * blend;
  pose.scale.set(1 + .014 * breath, 1 - .009 * breath, 1 + .019 * breath);
  const glow = 1 + (quick || unit.modifiers.dd || unit.modifiers.arcane ? .28 : 0)
    + (requiem ? charge ** 1.65 * 1.9 : 0) + impact * .48 + .08 * Math.sin(rhythm);
  for (const { material, baseGlow } of rig.surfaces) {
    if (baseGlow !== undefined) material.emissiveIntensity = baseGlow * glow;
  }
}

export function animateActor(actor, unit, time, cycloneLift = 0, state) {
  const mesh = actor.mesh;
  const dt = Math.max(0, Math.min(.1, time - (actor.time ?? time)));
  const dx = unit.x - (actor.x ?? unit.x), dz = unit.y - (actor.z ?? unit.y);
  const displacement = Math.hypot(dx, dz);
  const distance = Math.min(30, displacement);
  const turn = (unit.angle || 0) - (actor.angle ?? unit.angle ?? 0);
  const { rig } = mesh.userData;
  if (rig?.glb) {
    const teleported = actor.teleportSequence !== unit.teleportSequence;
    const travel = dt && !teleported && displacement < 55 ? distance : 0;
    const attack = alternatingAttack(actor, unit, time, attackPose(unit));
    if (rig.pudgeSkin) animatePudgeRig(rig, actor, unit, time, dt, travel, attack, cycloneLift);
    else animateGlb(actor, rig, unit, time, travel, turn, dt, attack, cycloneLift, state);
    mesh.scale.setScalar(HERO_MODEL_SCALE * Math.min(1, .3 + (time - (unit.respawnedAt ?? -Infinity)) * 3));
    // Interpolation updates the displayed position between snapshots with the same match time.
    // Keep the sample until that clock advances so the next stride sees the full distance.
    if (time !== actor.time || teleported) {
      actor.x = unit.x;
      actor.z = unit.y;
      actor.angle = unit.angle;
      actor.teleportSequence = unit.teleportSequence;
    }
    actor.time = time;
    return;
  }
  const speed = dt ? Math.min(1, distance / (dt * 150)) : 0;
  actor.stride = (actor.stride || 0) + distance * .13;
  const cast = unit.casting;
  const progress = cast ? 1 - cast.remaining / cast.castPoint : 0;
  const ultimate = cast?.slot === 'R' && cast.kind !== 'dismember';
  const attack = attackPose(unit);
  const thrust = attack + (ultimate ? 0 : progress);
  const moving = unit.type === 'hero' || unit.type === 'courier' || unit.type === 'creep' || unit.type === 'neutral';
  const blend = 1 - Math.exp(-dt * 28);
  mesh.rotation.z += ((moving ? -.13 * speed - .32 * thrust : 0) - mesh.rotation.z) * blend;
  mesh.rotation.x += ((moving ? Math.max(-.25, Math.min(.25, Math.sin(turn) * 3)) : 0) - mesh.rotation.x) * blend;
  if (unit.modifiers?.cyclone) mesh.rotation.y += time * 8;
  if (unit.type === 'creep') mesh.position.y += Math.abs(Math.sin(actor.stride)) * speed * 4;
  if (unit.type === 'neutral') {
    mesh.position.y += animateNeutral(mesh, time, actor.phase, { unit, speed, stride: actor.stride, attack });
  }
  actor.lift = (actor.lift || 0) + ((ultimate ? progress * (24 + Math.sin(time * 48) * 3) : 0) - (actor.lift || 0)) * blend;
  mesh.position.y += actor.lift;
  if (unit.type === 'courier') {
    const rig = mesh.userData.rig;
    const destination = isCourierFlying(unit) && time - (unit.flightStartedAt ?? -Infinity) >= .24 ? 1 : 0;
    rig.flight ??= destination;
    rig.flight += (destination - rig.flight) * (1 - Math.exp(-dt * 6));
    mesh.position.y += rig.flight * (57 + Math.sin(time * 3) * 4);
  }
  if (unit.type === 'hero') mesh.scale.setScalar(HERO_MODEL_SCALE * Math.min(1, .3 + (time - (unit.respawnedAt ?? -Infinity)) * 3));
  if (rig?.pudge) animatePudge(rig, unit, time, speed, actor.stride, attack);
  else if (rig) animateActorModel(rig, unit, time, speed, actor.stride, attack, cast?.slot, progress);
  actor.time = time;
  actor.x = unit.x;
  actor.z = unit.y;
  actor.angle = unit.angle;
}
