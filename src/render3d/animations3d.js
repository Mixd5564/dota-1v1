import { getAttackPoint, getFrostAttackTimeFactor } from '../engine/attributes.js';
import { animateActorModel, HERO_MODEL_SCALE } from './actorModels.js';
import { isCourierFlying } from '../engine/courier.js';
import { animatePudge } from './pudgeModel.js';

export function attackPose(unit) {
  const attackPoint = getAttackPoint(unit);
  if (unit.windupRemaining != null && attackPoint > 0)
    return -(1 - Math.max(0, unit.windupRemaining) / attackPoint);
  const age = unit.attackCooldown * getFrostAttackTimeFactor(unit) - unit.cooldownRemaining;
  return age >= 0 && age < .13 ? 1 - age / .13 : 0;
}

export function animateActor(actor, unit, time) {
  const mesh = actor.mesh;
  const dt = Math.max(0, Math.min(.1, time - (actor.time ?? time)));
  const dx = unit.x - (actor.x ?? unit.x), dz = unit.y - (actor.z ?? unit.y);
  const distance = Math.min(30, Math.hypot(dx, dz));
  const speed = dt ? Math.min(1, distance / (dt * 150)) : 0;
  const turn = (unit.angle || 0) - (actor.angle ?? unit.angle ?? 0);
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
  const { rig } = mesh.userData;
  if (rig?.pudge) animatePudge(rig, unit, time, speed, actor.stride, attack);
  else if (rig) animateActorModel(rig, unit, time, speed, actor.stride, attack, cast?.slot, progress);
  actor.time = time;
  actor.x = unit.x;
  actor.z = unit.y;
  actor.angle = unit.angle;
}
